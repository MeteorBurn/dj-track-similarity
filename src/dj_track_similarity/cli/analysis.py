from __future__ import annotations

from pathlib import Path
from typing import Optional

import typer

from ..analysis.config import (
    DEFAULT_ANALYSIS_DEVICE,
    DEFAULT_ANALYSIS_INFERENCE_BATCH_SIZE,
    DEFAULT_ANALYSIS_TOP_K,
    DEFAULT_ANALYSIS_TRACK_BATCH_SIZE,
    DEFAULT_SONARA_BATCH_SIZE,
    MAX_ANALYSIS_INFERENCE_BATCH_SIZE,
    MAX_ANALYSIS_TOP_K,
    MAX_ANALYSIS_TRACK_BATCH_SIZE,
    MAX_SONARA_BATCH_SIZE,
    ML_ANALYSIS_MODEL_ORDER,
    MIN_ANALYSIS_INFERENCE_BATCH_SIZE,
    MIN_ANALYSIS_TOP_K,
    MIN_ANALYSIS_TRACK_BATCH_SIZE,
    MIN_SONARA_BATCH_SIZE,
    build_analysis_job_config,
    parse_analysis_models_text,
)
from ..analysis.jobs import AnalysisJobManager
from ..analysis.sonara_runtime import (
    DEFAULT_SONARA_BPM_PRESET,
    SONARA_BPM_PRESETS,
    SONARA_BPM_RANGE_NONE,
)
from ..classifier.scoring import analyze_classifier as run_classifier_analysis
from .common import DATABASE_OPTION_HELP, _db
from .progress import _run_cli_job_with_progress


_SONARA_BPM_RANGE_HELP = (
    "SONARA BPM analysis range: a preset ("
    + ", ".join(f"{name} {low:g}-{high:g}" for name, (low, high) in SONARA_BPM_PRESETS.items())
    + f"), {SONARA_BPM_RANGE_NONE} for SONARA's own tempo unfolded, or MIN-MAX such as "
    "68-135, where MAX + 1 is at least twice MIN. A tempo outside the range is folded "
    "into it by octaves. Defaults to the library's range, or "
    f"{DEFAULT_SONARA_BPM_PRESET} for a library without SONARA analysis."
)


def _parse_analysis_models(value: str) -> list[str]:
    try:
        return list(parse_analysis_models_text(value))
    except ValueError as error:
        raise typer.BadParameter(str(error)) from error


def analyze(
    db_path: Optional[Path] = typer.Option(None, "--db", help=DATABASE_OPTION_HELP),
    limit: Optional[int] = typer.Option(None, "--limit"),
    models: str = typer.Option(",".join(ML_ANALYSIS_MODEL_ORDER), "--models", help="Comma-separated ML models, or SONARA alone: maest,mert_v2,sheetsage2,muq,mulan,clap | sonara."),
    device: str = typer.Option(DEFAULT_ANALYSIS_DEVICE, "--device", help="Embedding device: auto, cpu, or cuda."),
    top_k: int = typer.Option(
        DEFAULT_ANALYSIS_TOP_K,
        "--top-k",
        min=MIN_ANALYSIS_TOP_K,
        max=MAX_ANALYSIS_TOP_K,
        help="Number of MAEST genre labels to store per track.",
    ),
    track_batch_size: int = typer.Option(
        DEFAULT_ANALYSIS_TRACK_BATCH_SIZE,
        "--track-batch-size",
        min=MIN_ANALYSIS_TRACK_BATCH_SIZE,
        max=MAX_ANALYSIS_TRACK_BATCH_SIZE,
        help="Number of decoded tracks held and processed together.",
    ),
    inference_batch_size: int = typer.Option(
        DEFAULT_ANALYSIS_INFERENCE_BATCH_SIZE,
        "--inference-batch-size",
        min=MIN_ANALYSIS_INFERENCE_BATCH_SIZE,
        max=MAX_ANALYSIS_INFERENCE_BATCH_SIZE,
        help="MERT-v2/CLAP/MAEST model inference batch size.",
    ),
    sonara_batch_size: Optional[int] = typer.Option(
        None,
        "--sonara-batch-size",
        min=MIN_SONARA_BATCH_SIZE,
        max=MAX_SONARA_BATCH_SIZE,
        help="Native SONARA/Symphonia file batch size (default 32 direct, 8 staged); independent from ML batching.",
    ),
    sonara_bpm_range: Optional[str] = typer.Option(
        None,
        "--sonara-bpm-range",
        help=_SONARA_BPM_RANGE_HELP,
    ),
    sonara_staged: bool = typer.Option(False, "--sonara-staged", help="Enable SONARA Staged Mode (SSD staging + multi-process Rayon pipeline for HDD optimization)."),
    sonara_staging_path: Optional[str] = typer.Option(None, "--sonara-staging-path", help="SONARA staging folder (SSD recommended). Required when --sonara-staged is enabled."),
    sonara_processes: int = typer.Option(4, "--sonara-processes", min=1, max=16, help="SONARA staged: parallel worker processes."),
    sonara_threads: int = typer.Option(5, "--sonara-threads", min=1, max=64, help="SONARA staged: Rayon threads per worker process."),
    sonara_stage_size: int = typer.Option(64, "--sonara-stage-size", min=1, max=512, help="SONARA staged: max files in staging directory."),
    ml_staged: bool = typer.Option(False, "--ml-staged", help="Enable ML Staged Mode (copy→decode→inference pipeline for HDD optimization)."),
    ml_staging_path: Optional[str] = typer.Option(None, "--ml-staging-path", help="ML staging folder (SSD recommended). Required when --ml-staged is enabled."),
    ml_copy_workers: int = typer.Option(4, "--ml-copy-workers", min=1, max=16, help="ML staged: parallel copy workers (HDD→SSD)."),
    ml_decode_workers: int = typer.Option(8, "--ml-decode-workers", min=1, max=32, help="ML staged: parallel TorchCodec decoders."),
    ml_stage_size: int = typer.Option(64, "--ml-stage-size", min=1, max=512, help="ML staged: max files in staging directory."),
) -> None:
    effective_sonara_batch_size = (
        sonara_batch_size
        if sonara_batch_size is not None
        else (8 if sonara_staged else DEFAULT_SONARA_BATCH_SIZE)
    )
    sonara_staging_config = None
    if sonara_staged:
        if not sonara_staging_path:
            typer.secho(
                "Error: --sonara-staging-path is required when --sonara-staged is enabled",
                err=True,
                fg=typer.colors.RED,
            )
            raise typer.Exit(1)
        staging_root = Path(sonara_staging_path)
        if not staging_root.is_dir():
            typer.secho(
                f"Error: SONARA staging folder does not exist: {staging_root}",
                err=True,
                fg=typer.colors.RED,
            )
            raise typer.Exit(1)
        from ..analysis.sonara_staging import SonaraStagingConfig
        sonara_staging_config = SonaraStagingConfig(
            root=staging_root,
            processes=sonara_processes,
            rayon_threads=sonara_threads,
            max_native_batch_size=effective_sonara_batch_size,
            stage_size=sonara_stage_size,
        )

    # Validate and build ML staging config if enabled
    ml_staging_config = None
    if ml_staged:
        if not ml_staging_path:
            typer.secho(
                "Error: --ml-staging-path is required when --ml-staged is enabled",
                err=True,
                fg=typer.colors.RED,
            )
            raise typer.Exit(1)
        staging_root = Path(ml_staging_path)
        if not staging_root.is_dir():
            typer.secho(
                f"Error: ML staging folder does not exist: {staging_root}",
                err=True,
                fg=typer.colors.RED,
            )
            raise typer.Exit(1)
        from ..analysis.ml_staging import MLStagingConfig
        ml_staging_config = MLStagingConfig(
            root=staging_root,
            copy_workers=ml_copy_workers,
            decode_workers=ml_decode_workers,
            stage_size=ml_stage_size,
            inference_batch_size=inference_batch_size,
        )

    try:
        selected_models = _parse_analysis_models(models)
        config = build_analysis_job_config(
            models=selected_models,
            limit=limit,
            device=device,
            top_k=top_k,
            track_batch_size=track_batch_size,
            inference_batch_size=inference_batch_size,
            sonara_batch_size=effective_sonara_batch_size,
            sonara_mode="staged" if sonara_staged else "direct",
            sonara_bpm_range=sonara_bpm_range,
            sonara_staging_config=sonara_staging_config,
            ml_staging_config=ml_staging_config,
        )
    except ValueError as error:
        raise typer.BadParameter(str(error)) from error
    manager = AnalysisJobManager(_db(db_path))
    try:
        job_id = manager.create_job(
            models=list(config.models),
            limit=config.limit,
            device=config.device,
            top_k=config.top_k,
            track_batch_size=config.track_batch_size,
            inference_batch_size=config.inference_batch_size,
            sonara_batch_size=config.sonara_batch_size,
            sonara_mode=config.sonara_mode,
            sonara_bpm_range=sonara_bpm_range,
            sonara_staging_config=config.sonara_staging_config,
            ml_staging_config=config.ml_staging_config,
        )
        status = _run_cli_job_with_progress(manager, job_id, label=",".join(config.models))
    except (FileNotFoundError, RuntimeError, ValueError) as error:
        typer.secho(str(error), err=True, fg=typer.colors.RED)
        raise typer.Exit(1) from error
    finally:
        manager.close()
    result_summary = (
        f"state={status.state} total={status.total} processed={status.processed} "
        f"analyzed={status.analyzed} failed={status.failed} models={','.join(status.models)}"
    )
    if config.models == ("sonara",):
        result_summary += (
            f" sonara_batch_size={config.sonara_batch_size}"
            + (
                f" sonara_bpm={SONARA_BPM_RANGE_NONE}"
                if status.sonara_bpm_min is None or status.sonara_bpm_max is None
                else f" sonara_bpm={status.sonara_bpm_min:g}-{status.sonara_bpm_max:g}"
            )
        )
    else:
        result_summary += (
            f" device={status.device} top_k={status.top_k}"
            f" track_batch_size={status.track_batch_size} inference_batch_size={status.inference_batch_size}"
        )
    typer.echo(result_summary)


def analyze_classifier(
    classifier: str = typer.Argument(..., help="Classifier key, for example live_instrumentation."),
    db_path: Optional[Path] = typer.Option(None, "--db", help=DATABASE_OPTION_HELP),
    model_path: Optional[Path] = typer.Option(None, "--model"),
    limit: Optional[int] = typer.Option(None, "--limit"),
) -> None:
    try:
        result = run_classifier_analysis(_db(db_path), classifier=classifier, model_path=model_path, limit=limit)
    except (FileNotFoundError, RuntimeError, ValueError) as error:
        typer.secho(str(error), err=True, fg=typer.colors.RED)
        raise typer.Exit(1) from error
    for warning in result.get("warnings", []):
        typer.secho(f"warning: {warning}", err=True, fg=typer.colors.YELLOW)
    typer.echo(
        f"classifier={result['classifier']} scored={result['scored']} "
        f"skipped={result['skipped']} model={result['model']}"
    )


def register_commands(app: typer.Typer) -> None:
    app.command()(analyze)
    app.command('analyze-classifier')(analyze_classifier)
    app.command('export-maest-mel')(export_maest_mel)


def export_maest_mel(
    track_id: int = typer.Argument(..., min=1),
    db_path: Path = typer.Option(..., "--db", exists=True, dir_okay=False, help=DATABASE_OPTION_HELP),
    output: Path = typer.Option(..., "--output", help="New .npz file containing mel, embedding and metadata_json."),
    device: str = typer.Option(DEFAULT_ANALYSIS_DEVICE, "--device"),
    top_k: int = typer.Option(DEFAULT_ANALYSIS_TOP_K, "--top-k", min=MIN_ANALYSIS_TOP_K, max=MAX_ANALYSIS_TOP_K),
) -> None:
    from ..analysis.maest_export import write_maest_mel_export

    if output.suffix.lower() != ".npz" or output.exists() or not output.parent.is_dir():
        raise typer.BadParameter("Choose a new .npz file in an existing output directory", param_hint="--output")
    database = _db(db_path, configure_file_logging=False)
    manager = AnalysisJobManager(database)
    try:
        export = manager.export_maest_mel(
            track_id, device=device, top_k=top_k,
        )
        write_maest_mel_export(export, output)
    except (OSError, RuntimeError, ValueError) as error:
        typer.secho(str(error), err=True, fg=typer.colors.RED)
        raise typer.Exit(1) from error
    finally:
        manager.close()
    typer.echo(f"output={output.resolve()} track_id={track_id}")
