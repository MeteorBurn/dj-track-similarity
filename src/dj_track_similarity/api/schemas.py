from __future__ import annotations

from typing import Annotated, Any, ClassVar, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    ValidationInfo,
    field_validator,
    model_validator,
)

from ..analysis.config import (
    ANALYSIS_DEVICE_PATTERN,
    DEFAULT_ANALYSIS_DEVICE,
    DEFAULT_ANALYSIS_INFERENCE_BATCH_SIZE,
    ML_ANALYSIS_MODEL_ORDER,
    DEFAULT_ANALYSIS_TOP_K,
    DEFAULT_ANALYSIS_TRACK_BATCH_SIZE,
    DEFAULT_SONARA_BATCH_SIZE,
    MAX_ANALYSIS_INFERENCE_BATCH_SIZE,
    MAX_ANALYSIS_TOP_K,
    MAX_ANALYSIS_TRACK_BATCH_SIZE,
    MAX_SONARA_BATCH_SIZE,
    MIN_ANALYSIS_INFERENCE_BATCH_SIZE,
    MIN_ANALYSIS_TOP_K,
    MIN_ANALYSIS_TRACK_BATCH_SIZE,
    MIN_SONARA_BATCH_SIZE,
    parse_sonara_bpm_range,
)
from ..analysis_models import EMBEDDING_LAYERS
from ..db.embedding_layers import validate_embedding_blend, validate_embedding_layer
from ..library_models import SheetSage2Features
from ..scanner import SUPPORTED_AUDIO_EXTENSIONS


EmbeddingSource = Literal["mert_v2", "sheetsage2", "maest", "muq", "mulan", "clap"]
EvaluationSource = Literal["mert_v2", "maest", "muq", "mulan", "sonara", "clap"]
EvaluationPairReasonTag = Literal[
    "good_groove",
    "good_density",
    "good_texture",
    "good_mood",
    "good_tonal",
    "too_vocal",
    "bad_density",
    "bad_tonal",
    "too_obvious",
    "interesting_adjacent",
    "wrong_energy",
    "wrong_texture",
    "bad_transition_risk",
]
EvaluationTrackId = Annotated[int, Field(ge=1)]
EvaluationTopK = Annotated[int, Field(ge=1, le=100)]
TrackId = Annotated[int, Field(ge=1)]


def _reject_duplicates(values: list[Any], info: ValidationInfo) -> list[Any]:
    """Reject repeated entries, naming the field the request used."""

    if len(set(values)) != len(values):
        raise ValueError(f"{info.field_name} must be unique")
    return values


_unique = AfterValidator(_reject_duplicates)

# The feedback lookup carries every result of one text search.
TEXT_SEARCH_MAX_RESULTS = 1000


class ScanRequest(BaseModel):
    root: str
    workers: int = Field(default=8, ge=1, le=64)
    limit: int | None = Field(default=None, ge=1, le=100_000)
    extensions: set[str] = Field(default_factory=lambda: set(SUPPORTED_AUDIO_EXTENSIONS))
    min_duration_seconds: int | None = Field(default=None, ge=1)
    max_duration_seconds: int | None = Field(default=None, ge=1)

    @field_validator("extensions")
    @classmethod
    def _supported_extensions(cls, value: set[str]) -> set[str]:
        normalized = {extension.lower() for extension in value}
        unsupported = normalized - SUPPORTED_AUDIO_EXTENSIONS
        if unsupported:
            raise ValueError(
                "unsupported audio extensions: " + ", ".join(sorted(unsupported))
            )
        if not normalized:
            raise ValueError("at least one audio extension is required")
        return normalized

    @model_validator(mode="after")
    def _duration_range_is_ordered(self) -> "ScanRequest":
        if (
            self.min_duration_seconds is not None
            and self.max_duration_seconds is not None
            and self.min_duration_seconds > self.max_duration_seconds
        ):
            raise ValueError("min_duration_seconds must not exceed max_duration_seconds")
        return self


class TagRefreshRequest(BaseModel):
    workers: int = Field(default=8, ge=1, le=64)


class RelocateLibraryRequest(BaseModel):
    old_root: str
    new_root: str
    apply: bool = False


class AudioDedupScanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    path_contains: list[str] = Field(default_factory=list)
    search_mode: Literal["fingerprint_scan", "fingerprint_lsh"] = "fingerprint_scan"
    limit_groups: int | None = None
    detect_fake_bitrate: bool = False


class AudioDedupGroupSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")

    group_id: int
    track_ids: list[int] = Field(min_length=1)


class AudioDedupDeleteRequest(BaseModel):
    """One confirmed batch of reviewer-selected duplicates.

    Nothing else deletes audio: the scan is report-only, so a copy leaves the
    disk exactly when a reviewer marked it and typed the confirmation phrase.
    """

    model_config = ConfigDict(extra="forbid")

    selections: list[AudioDedupGroupSelection] = Field(min_length=1)
    # The path filter the reviewer had applied. The delete gate re-checks it, so
    # a copy that was off screen cannot be deleted by a request naming it.
    path_filter: str = ""
    deletion_mode: Literal["trash", "permanent"] = "trash"
    confirmation: str


class DatabaseSwitchRequest(BaseModel):
    path: str
    # A missing file is refused unless the owner confirmed creating a new library.
    create: bool = False


class ClearLibraryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    catalog_uuid: str = Field(min_length=1)


class DatabaseDialogResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    path: str | None
    exists: bool


class DatabaseStateResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    path: str | None
    evaluation_path: str | None
    catalog_uuid: str | None
    selected: bool


class MaestMelExportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    catalog_uuid: str = Field(min_length=1)
    track_uuid: str = Field(min_length=1)
    device: str = Field(default=DEFAULT_ANALYSIS_DEVICE, pattern=ANALYSIS_DEVICE_PATTERN)
    top_k: int = Field(default=DEFAULT_ANALYSIS_TOP_K, ge=MIN_ANALYSIS_TOP_K, le=MAX_ANALYSIS_TOP_K)


class AnalysisJobRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    limit: int | None = None
    models: list[str] = Field(default_factory=lambda: list(ML_ANALYSIS_MODEL_ORDER))
    device: str = Field(
        default=DEFAULT_ANALYSIS_DEVICE, pattern=ANALYSIS_DEVICE_PATTERN
    )
    top_k: int = Field(
        default=DEFAULT_ANALYSIS_TOP_K, ge=MIN_ANALYSIS_TOP_K, le=MAX_ANALYSIS_TOP_K
    )
    track_batch_size: int = Field(
        default=DEFAULT_ANALYSIS_TRACK_BATCH_SIZE,
        ge=MIN_ANALYSIS_TRACK_BATCH_SIZE,
        le=MAX_ANALYSIS_TRACK_BATCH_SIZE,
    )
    inference_batch_size: int = Field(
        default=DEFAULT_ANALYSIS_INFERENCE_BATCH_SIZE,
        ge=MIN_ANALYSIS_INFERENCE_BATCH_SIZE,
        le=MAX_ANALYSIS_INFERENCE_BATCH_SIZE,
    )
    sonara_batch_size: int = Field(
        default=DEFAULT_SONARA_BATCH_SIZE,
        ge=MIN_SONARA_BATCH_SIZE,
        le=MAX_SONARA_BATCH_SIZE,
    )
    # A preset name, none (SONARA's tempo unfolded) or MIN-MAX. Omitted: the
    # library's claimed range, or the default preset for a fresh library.
    sonara_bpm_range: str | None = None

    @field_validator("sonara_bpm_range")
    @classmethod
    def _valid_sonara_bpm_range(cls, value: str | None) -> str | None:
        if value is not None:
            parse_sonara_bpm_range(value)
        return value


class ClassifierAnalyzeRequest(BaseModel):
    limit: int | None = None


class SonaraStagedSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    folder: str = ""
    processes: int = Field(default=4, ge=1, le=16)
    threads: int = Field(default=4, ge=1, le=64)
    batch_size: int = Field(default=4, ge=1, le=16)
    stage_size: int = Field(default=32, ge=1, le=512)


class SonaraPipelineSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: Literal["direct", "staged"] = "direct"
    direct_batch_size: int = Field(
        default=DEFAULT_SONARA_BATCH_SIZE,
        ge=MIN_SONARA_BATCH_SIZE,
        le=MAX_SONARA_BATCH_SIZE,
    )
    # A preset name, none (SONARA's tempo unfolded) or MIN-MAX. Omitted: the
    # library's claimed range, or the default preset for a fresh library.
    bpm_range: str | None = None
    staged: SonaraStagedSettings = Field(default_factory=SonaraStagedSettings)

    @field_validator("bpm_range")
    @classmethod
    def _valid_bpm_range(cls, value: str | None) -> str | None:
        if value is not None:
            parse_sonara_bpm_range(value)
        return value


class MLStagedSettings(BaseModel):
    """ML Staged Mode settings for the isolated copy/decode/inference pipeline."""

    model_config = ConfigDict(extra="forbid")

    folder: str = ""
    copy_workers: int = Field(default=4, ge=1, le=16)
    decode_workers: int = Field(default=8, ge=1, le=32)
    stage_size: int = Field(default=64, ge=1, le=512)
    inference_batch_size: int = Field(
        default=DEFAULT_ANALYSIS_INFERENCE_BATCH_SIZE,
        ge=MIN_ANALYSIS_INFERENCE_BATCH_SIZE,
        le=MAX_ANALYSIS_INFERENCE_BATCH_SIZE,
    )


class MlPipelineSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    models: list[str] = Field(default_factory=lambda: list(ML_ANALYSIS_MODEL_ORDER))
    device: str = Field(
        default=DEFAULT_ANALYSIS_DEVICE, pattern=ANALYSIS_DEVICE_PATTERN
    )
    top_k: int = Field(
        default=DEFAULT_ANALYSIS_TOP_K, ge=MIN_ANALYSIS_TOP_K, le=MAX_ANALYSIS_TOP_K
    )
    track_batch_size: int = Field(
        default=DEFAULT_ANALYSIS_TRACK_BATCH_SIZE,
        ge=MIN_ANALYSIS_TRACK_BATCH_SIZE,
        le=MAX_ANALYSIS_TRACK_BATCH_SIZE,
    )
    inference_batch_size: int = Field(
        default=DEFAULT_ANALYSIS_INFERENCE_BATCH_SIZE,
        ge=MIN_ANALYSIS_INFERENCE_BATCH_SIZE,
        le=MAX_ANALYSIS_INFERENCE_BATCH_SIZE,
    )
    mode: Literal["direct", "staged"] = "direct"
    staged: MLStagedSettings = Field(default_factory=MLStagedSettings)


class SonaraPipelineRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    stage: Literal["sonara"]
    limit: int | None = None
    sonara: SonaraPipelineSettings = Field(default_factory=SonaraPipelineSettings)


class MlPipelineRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    stage: Literal["ml"]
    limit: int | None = None
    ml: MlPipelineSettings = Field(default_factory=MlPipelineSettings)


# One stage per run: SONARA and ML are never combined, so a block of the other
# layer is refused by validation instead of being dropped.
AnalysisPipelineRequest = Annotated[
    SonaraPipelineRequest | MlPipelineRequest, Field(discriminator="stage")
]


class ClassifierResetRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    classifier_key: str = Field(min_length=1)


class AnalysisResetRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    analysis_family: Literal["sonara", "maest", "mert_v2", "sheetsage2", "muq", "mulan", "clap"]


class SearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    analysis_family: Literal["maest", "mert_v2", "sheetsage2", "muq", "mulan", "clap"] = "mert_v2"
    # None reads the family's default layer.
    layer: int | None = Field(default=None, strict=True)
    # A second stored layer scored together with ``layer``; None searches one layer.
    blend_layer: int | None = Field(default=None, strict=True)
    seed_track_ids: Annotated[list[TrackId], _unique] = Field(min_length=1)
    limit: int = Field(default=10, ge=1, le=1000)
    min_similarity: float | None = Field(default=None, ge=0.0, le=1.0)
    epsilon: float | None = Field(default=None, ge=0.0)
    noise: float = Field(default=0.0, ge=0.0, le=1.0)

    @model_validator(mode="after")
    def _layer_belongs_to_family(self) -> "SearchRequest":
        validate_embedding_layer(self.analysis_family, self.layer)
        validate_embedding_blend(self.analysis_family, self.layer, self.blend_layer)
        return self


class EmbeddingRandomTrackRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    analysis_family: Literal["maest", "mert_v2", "sheetsage2", "muq", "mulan", "clap"] = "mert_v2"
    # None reads the family's default layer.
    layer: int | None = Field(default=None, strict=True)
    exclude_track_ids: Annotated[list[TrackId], _unique] = Field(default_factory=list)

    @model_validator(mode="after")
    def _layer_belongs_to_family(self) -> "EmbeddingRandomTrackRequest":
        validate_embedding_layer(self.analysis_family, self.layer)
        return self


class SonaraMixerWeights(BaseModel):
    timbre: float = Field(default=1.0, ge=0.0, le=5.0)
    rhythm: float = Field(default=1.0, ge=0.0, le=5.0)
    dynamics: float = Field(default=0.8, ge=0.0, le=5.0)
    harmonic: float = Field(default=0.8, ge=0.0, le=5.0)
    tempo: float = Field(default=0.35, ge=0.0, le=5.0)


class SonaraModifiers(BaseModel):
    energy: float = Field(default=0.0, ge=-1.0, le=1.0)
    valence: float = Field(default=0.0, ge=-1.0, le=1.0)
    acousticness: float = Field(default=0.0, ge=-1.0, le=1.0)
    brightness: float = Field(default=0.0, ge=-1.0, le=1.0)
    rhythm_density: float = Field(default=0.0, ge=-1.0, le=1.0)
    dynamic_range: float = Field(default=0.0, ge=-1.0, le=1.0)
    loudness: float = Field(default=0.0, ge=-1.0, le=1.0)
    vocalness: float = Field(default=0.0, ge=-1.0, le=1.0)
    aggression: float = Field(default=0.0, ge=-1.0, le=1.0)


class SonaraSearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    seed_track_ids: Annotated[list[TrackId], _unique] = Field(min_length=1, max_length=5)
    limit: int = Field(default=10, ge=1, le=1000)
    min_similarity: float | None = Field(default=None, ge=0.0, le=1.0)
    mixer_weights: SonaraMixerWeights | None = None
    modifiers: SonaraModifiers | None = None


class SonaraRandomTrackRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    exclude_track_ids: Annotated[list[TrackId], _unique] = Field(default_factory=list)


class DjSetReferenceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    track_id: TrackId
    # "reference" steers the set and stays out of it; "pinned" is placed in it.
    role: Literal["reference", "pinned"]
    slot: int | None = Field(default=None, ge=1)


class DjSetDirectionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    axis: Literal[
        "energy",
        "valence",
        "acousticness",
        "brightness",
        "rhythm_density",
        "dynamic_range",
        "loudness",
        "aggression",
    ]
    relation: Literal["lower", "similar", "higher"]
    # Library percentile points.
    margin: float = Field(default=10.0, ge=0.0, le=50.0)


class DjSetClassifierRangeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    classifier_key: str = Field(min_length=1)
    low: float = Field(ge=0.0, le=1.0)
    high: float = Field(ge=0.0, le=1.0)


class DjSetStageRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str = Field(pattern=r"^[a-z0-9_]{1,32}$")
    # A relative weight: the shares are normalised by their sum.
    share: float = Field(gt=0.0, le=100.0)
    intensity_start: float = Field(ge=0.0, le=1.0)
    intensity_end: float = Field(ge=0.0, le=1.0)
    bpm_start: float = Field(ge=60.0, le=200.0)
    bpm_end: float = Field(ge=60.0, le=200.0)
    # Camelot steps from the key the set opens in; None leaves the key free.
    key_step: int | None = Field(default=None, ge=-11, le=11)
    # Whether the mode flips against that opening key (A <-> B).
    key_flip: bool = False
    # Score ranges every track of the stage has to sit in.
    classifiers: list[DjSetClassifierRangeRequest] = Field(default_factory=list, max_length=4)


class DjSetBuildRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tracks: int = Field(default=15, ge=5, le=60)
    preset: str = "arch"
    # None builds on the preset's own stages.
    stages: list[DjSetStageRequest] | None = Field(default=None, min_length=2, max_length=8)
    references: list[DjSetReferenceRequest] = Field(default_factory=list, max_length=5)
    pool_model: EmbeddingSource = "mert_v2"
    pool_size: int = Field(default=2000, ge=100, le=20000)
    direction: DjSetDirectionRequest | None = None
    variety: float = Field(default=0.35, ge=0.0, le=1.0)
    # None draws a seed; the response returns it so the set can be rebuilt.
    seed: int | None = Field(default=None, ge=0, le=2**32 - 1)


class TextSearchRequest(BaseModel):
    """One prompt bank searched against one text-embedding family.

    ``positive_queries`` is the whole bank: every line is embedded and the bank
    is averaged. There is deliberately no second field holding the same prompt
    as one string, and no switch that reduces the bank to its first line.
    """

    model_config = ConfigDict(extra="forbid")

    positive_queries: list[str] = Field(min_length=1)
    analysis_family: Literal["clap", "mulan"] = "clap"
    negative_queries: list[str] = Field(default_factory=list)
    negative_weight: float | None = Field(default=None, ge=0.0, le=2.0)
    limit: int = Field(default=10, ge=1, le=TEXT_SEARCH_MAX_RESULTS)
    min_similarity: float | None = Field(default=None, ge=0.0, le=1.0)
    device: str = Field(
        default=DEFAULT_ANALYSIS_DEVICE, pattern=ANALYSIS_DEVICE_PATTERN
    )
    # The selected labels the bank was composed from; part of the query
    # identity that stored feedback is keyed by.
    preset_keys: list[Annotated[str, Field(min_length=1)]] = Field(
        default_factory=list, max_length=64
    )
    # Pull the query toward the tracks kept for these labels and away from the
    # ones rejected. Off unless asked for: a search that quietly moves with
    # past clicks cannot be told apart from one that answers the words.
    use_feedback: bool = False
    input_mode: Literal["preset", "custom"] = "custom"
    comparison_mode: Literal["single", "product_ab"] = "single"
    comparison_id: str | None = Field(default=None, min_length=1, max_length=128)



class TextQueryContextResponse(BaseModel):
    context_version: Literal[1]
    catalog_uuid: str
    analysis_family: Literal["clap", "mulan"]
    analysis_output_identity: dict[str, Any]
    bank_hash: str
    positive_queries: list[str]
    negative_queries: list[str]
    negative_weight: float
    composition: str
    selected_preset_keys: list[str]
    input_mode: Literal["preset", "custom"]
    scope: dict[str, Any]


class TextFeedbackStatusResponse(BaseModel):
    requested: bool
    applied: bool
    reason: str
    policy_version: str
    history_revision: str | None
    usable_relevant_count: int
    usable_irrelevant_count: int


class TextBankOriginResponse(BaseModel):
    input_mode: Literal["preset", "custom"]
    selected_preset_keys: list[str]
    bank_hash: str


class TextSearchExecutionResponse(BaseModel):
    run_id: str
    query_key: str
    query_context: TextQueryContextResponse
    executed_at: str
    code_revision: str | None
    device: str
    mode: Literal["single", "product_ab"]
    comparison_id: str | None
    bank_origin: TextBankOriginResponse
    limit: int
    eligible_count: int
    eligibility_digest: str | None
    eligibility_digest_reason: str | None
    feedback: TextFeedbackStatusResponse
    feedback_capability: Literal["ready", "absent", "incompatible"]


class TextSearchResponse(BaseModel):
    results: list[SimilaritySearchResultResponse]
    execution: TextSearchExecutionResponse


class TextSearchWarmupRequest(BaseModel):
    """Load one text-embedding family before a search waits on it.

    The first embedding after an idle period deserializes the pinned weights,
    which is tens of seconds. Asking for it up front moves that wait off the
    search instead of removing it.
    """

    model_config = ConfigDict(extra="forbid")

    analysis_family: Literal["clap", "mulan"] = "clap"
    device: str = Field(
        default=DEFAULT_ANALYSIS_DEVICE, pattern=ANALYSIS_DEVICE_PATTERN
    )


class TextSearchWarmupResponse(BaseModel):
    analysis_family: Literal["clap", "mulan"]
    device: str
    seconds: float


class TextSearchLoadedAdapter(BaseModel):
    analysis_family: Literal["clap", "mulan"]
    device: str


class TextSearchWarmupStatusResponse(BaseModel):
    """Which text-embedding families are resident right now.

    A search on a family that is not listed pays the weight load first; the
    UI reads this to say so while that first search waits.
    """

    loaded: list[TextSearchLoadedAdapter]


class TextSearchFeedbackRequest(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")
    run_id: str = Field(min_length=1)
    track_uuid: str = Field(min_length=1)
    verdict: Literal[-1, 0, 1]
    expected_revision: int = Field(ge=0)


class TextSearchFeedbackResponse(BaseModel):
    query_key: str
    track_uuid: str
    verdict: Literal[-1, 0, 1]
    revision: int


class TextQueryVerdictResponse(BaseModel):
    verdict: Literal[-1, 0, 1]
    revision: int


class TextSearchFeedbackLookupRequest(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")
    run_id: str = Field(min_length=1)
    track_uuids: list[str] = Field(min_length=1, max_length=TEXT_SEARCH_MAX_RESULTS)


class TextSearchFeedbackLookupResponse(BaseModel):
    query_key: str
    verdicts: dict[str, TextQueryVerdictResponse]


# The frontend owns the preset list (textPromptPresets.ts); the server checks
# only that a key is safe, such as "rhythm/breakbeat".
PROMPT_PRESET_KEY_PATTERN = r"^[a-z0-9][a-z0-9_/-]{0,63}$"


class PromptDecisionRequest(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")

    model: Literal["clap", "mulan", "both", "neither"]


class PromptDecisionResponse(PromptDecisionRequest):
    updated_at: str


class PromptDecisionsResponse(BaseModel):
    """The on-disk shape of the decisions file, returned as it is stored."""

    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")

    decisions: dict[
        Annotated[str, Field(pattern=PROMPT_PRESET_KEY_PATTERN)],
        PromptDecisionResponse,
    ] = Field(default_factory=dict)


class TrackIdentityRequest(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")

    track_id: TrackId
    catalog_uuid: str = Field(min_length=1)
    track_uuid: str = Field(min_length=1)


class FilteredTracksRequest(BaseModel):
    query: str = ""
    search_mode: str = Field(default="like", pattern="^(like|fts)$")
    preset: str = Field(default="all", pattern="^(all|syncopated)$")
    liked: bool = False
    classifier_min_scores: dict[str, float] = Field(default_factory=dict)


class TrackMutationIdentity(BaseModel):
    model_config = ConfigDict(extra="forbid")

    catalog_uuid: str = Field(min_length=1)
    track_uuid: str = Field(min_length=1)

    @field_validator("catalog_uuid", "track_uuid")
    @classmethod
    def _canonical_identity(cls, value: str) -> str:
        if value != value.strip():
            raise ValueError("must not contain surrounding whitespace")
        return value


class TrackLikedRequest(TrackMutationIdentity):
    liked: bool


class TrackDeleteRequest(TrackMutationIdentity):
    pass


class ExportRequest(BaseModel):
    name: str
    track_ids: list[int]
    output_dir: str
    format: str = Field(default="m3u", pattern="^(m3u|csv)$")


class GenreTagRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    catalog_uuid: str = Field(min_length=1)


class EvaluationPairFeedbackRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    session_id: int | None = Field(default=None, ge=1)
    seed_track_ids: Annotated[list[EvaluationTrackId], _unique] = Field(min_length=1, max_length=5)
    candidate_track_id: int = Field(ge=1)
    rating: int = Field(ge=0, le=3)
    reason_tags: list[EvaluationPairReasonTag] = Field(default_factory=list)
    notes: str | None = None
    source: str = Field(default="manual", min_length=1)


class EvaluationTransitionFeedbackRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    outgoing_track_id: int = Field(ge=1)
    incoming_track_id: int = Field(ge=1)
    rating: int = Field(ge=0, le=3)
    risk_tags: list[str] = Field(default_factory=list)
    notes: str | None = None
    source: str = Field(default="manual", min_length=1)


class EvaluationSourceProfileRunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    seed_track_ids: list[EvaluationTrackId] | None = Field(default=None, max_length=200)
    sample_count: int = Field(default=50, ge=1, le=200)
    sources: list[EvaluationSource] = Field(
        default_factory=lambda: ["mert_v2", "maest", "muq", "sonara", "clap"],
        min_length=1,
        max_length=5,
    )
    per_source: int = Field(default=30, ge=1, le=100)
    top_k: list[EvaluationTopK] = Field(
        default_factory=lambda: [10], min_length=1, max_length=5
    )
    random_seed: int = 123
    profile_name: str | None = None
    include_profile: bool = True


class EvaluationApplyScoreProfileRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    profile: dict[str, Any] | None = None
    weights: dict[str, float] | None = None
    name: str | None = None
    k: list[EvaluationTopK] = Field(
        default_factory=lambda: [5, 10], min_length=1, max_length=5
    )
    rrf_k: int = Field(default=60, ge=1, le=1000)

    @model_validator(mode="after")
    def require_profile_or_weights(self) -> "EvaluationApplyScoreProfileRequest":
        has_profile = self.profile is not None
        has_weights = self.weights is not None
        if has_profile == has_weights:
            raise ValueError("Provide exactly one of profile or weights")
        return self


class EvaluationWeightedCandidatesRunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    profile: dict[str, Any] | None = None
    weights: dict[str, float] | None = None
    name: str | None = None
    seed_track_ids: list[EvaluationTrackId] | None = Field(default=None, max_length=200)
    sample_count: int = Field(default=50, ge=1, le=200)
    sources: list[EvaluationSource] | None = Field(
        default=None, min_length=1, max_length=5
    )
    per_source: int = Field(default=30, ge=1, le=100)
    random_seed: int = 123
    rrf_k: int = Field(default=60, ge=1, le=1000)
    transition_risk_weight: float = Field(default=0.0, ge=0.0, le=1.0)
    record_session: bool = False
    limit_per_seed: int = Field(default=30, ge=1, le=100)

    @model_validator(mode="after")
    def require_profile_or_weights(self) -> "EvaluationWeightedCandidatesRunRequest":
        has_profile = self.profile is not None
        has_weights = self.weights is not None
        if has_profile == has_weights:
            raise ValueError("Provide exactly one of profile or weights")
        return self


class _ResponseModel(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")


class SonaraStatusOutputResponse(_ResponseModel):
    output_kind: Literal["core", "timeline", "embedding", "fingerprint"]
    present_count: int = Field(ge=0)
    missing_count: int = Field(ge=0)


class SonaraStatusResponse(_ResponseModel):
    catalog_uuid: str
    total_tracks: int = Field(ge=0)
    outputs: list[SonaraStatusOutputResponse]


class AnalysisCoverageResponse(_ResponseModel):
    sonara_core: bool
    maest_analysis: bool
    maest_embedding: bool
    mert_v2: bool
    sheetsage2: bool
    muq: bool
    mulan: bool
    clap: bool


class ClassifierScoreSummaryResponse(_ResponseModel):
    classifier_key: str
    score: float
    predicted_class: str
    score_bucket: Literal["low", "medium", "high"]
    confidence: float


class FileTechnicalResponse(_ResponseModel):
    file_size_bytes: int
    file_modified_ns: int
    audio_format: str | None
    sample_rate_hz: int | None
    channel_count: int | None
    bit_rate_bps: int | None
    bit_depth: int | None
    audio_duration_seconds: float | None
    last_scanned_at: str
    missing_since: str | None


class FileTagsResponse(_ResponseModel):
    title: str | None
    artist: str | None
    album: str | None
    tag_bpm: float | None
    tag_key: str | None
    comment: str | None
    year: int | None
    label: str | None
    country: str | None
    track_number: str | None
    genres: list[str]
    tags_read_at: str


class VectorSummaryResponse(_ResponseModel):
    vector_type: str
    dim: int


class SonaraCoreResponse(_ResponseModel):
    analysis_schema_version: int = Field(gt=0)
    detected_bpm: float | None
    raw_bpm: float | None
    bpm_confidence: float | None
    onset_density_per_second: float | None
    beat_count: int | None
    tempo_variability: float | None
    beat_grid_offset_seconds: float | None
    beat_grid_stability: float | None
    bpm_candidates: list[dict]  # decoded from bpm_candidates_json
    detected_key_name: str | None
    detected_key_camelot: str | None
    key_confidence: float | None
    predominant_chord: str | None
    chord_changes_per_second: float | None
    key_candidates: list[dict]  # decoded from key_candidates_json
    energy_score: float | None
    energy_level: int | None
    danceability_score: float | None
    valence_score: float | None
    acousticness_score: float | None
    dissonance_score: float | None
    spectral_centroid_hz: float | None
    spectral_bandwidth_hz: float | None
    spectral_rolloff_hz: float | None
    spectral_flatness: float | None
    zero_crossing_rate: float | None
    rms_mean: float | None
    rms_max: float | None
    integrated_loudness_lufs: float | None
    dynamic_range_db: float | None
    true_peak_dbtp: float | None
    replay_gain_db: float | None
    max_momentary_loudness_lufs: float | None
    loudness_range_lu: float | None
    analyzed_duration_seconds: float | None
    intro_end_seconds: float | None
    outro_start_seconds: float | None
    leading_silence_seconds: float | None
    trailing_silence_seconds: float | None
    energy_curve_hop_seconds: float | None
    energy_curve_sample_count: int | None
    energy_curve_min: float | None
    energy_curve_max: float | None
    energy_curve_mean: float | None
    energy_curve_stddev: float | None
    vocal_probability: float | None
    mood_happy_score: float | None
    mood_aggressive_score: float | None
    mood_relaxed_score: float | None
    mood_sad_score: float | None
    aggression_score: float | None
    aggression_confidence: float | None
    aggression_forcefulness: float | None
    aggression_harshness: float | None
    aggression_tension: float | None
    aggression_rhythm: float | None
    rms_std: float | None
    rms_delta_mean: float | None
    rms_iqr: float | None
    rms_p10: float | None
    rms_p90: float | None
    zero_crossing_rate_std: float | None
    spectral_centroid_std: float | None
    spectral_centroid_delta_mean: float | None
    spectral_centroid_iqr: float | None
    spectral_bandwidth_std: float | None
    spectral_bandwidth_delta_mean: float | None
    spectral_rolloff_std: float | None
    spectral_rolloff_p10: float | None
    spectral_rolloff_p90: float | None
    spectral_flatness_std: float | None
    spectral_flatness_iqr: float | None
    spectral_flatness_p10: float | None
    spectral_flatness_p90: float | None
    spectral_skewness_mean: float | None
    spectral_kurtosis_excess_mean: float | None
    spectral_slope_db_per_octave_mean: float | None
    spectral_decrease_mean: float | None
    spectral_flux_mean: float | None
    spectral_flux_std: float | None
    spectral_crest_mean: float | None
    spectral_entropy_mean: float | None
    spectral_irregularity_mean: float | None
    mel_bands_floor_db: float | None
    tuning_offset_cents: float | None
    tuning_confidence: float | None
    hpss_percussive_ratio: float | None
    rhythm_level_double_ratio: float | None
    rhythm_level_one_and_half_ratio: float | None
    rhythm_level_confidence: float | None
    rhythmic_regularity: float | None
    rhythmic_regularity_label: str | None
    rhythmic_regularity_confidence: float | None
    time_signature: str | None
    time_signature_confidence: float | None
    native_sample_rate: int | None
    ebur128_integrated_lufs: float | None
    ebur128_momentary_max_lufs: float | None
    ebur128_short_term_max_lufs: float | None
    ebur128_range_lu: float | None
    ebur128_true_peak_dbtp: float | None
    sample_peak_dbfs: float | None
    crest_factor_db: float | None
    crest_factor_frame_mean_db: float | None
    stereo_side_ratio: float | None
    stereo_side_ratio_low: float | None
    stereo_correlation_mean: float | None
    stereo_correlation_p05: float | None
    vector_summaries: list[VectorSummaryResponse]
    analyzed_at: str


class MaestGenreResponse(_ResponseModel):
    rank: int
    genre_name: str
    score: float


class MaestResponse(_ResponseModel):
    syncopated_rhythm: bool | None
    genres: list[MaestGenreResponse]
    analyzed_at: str


class EmbeddingSummaryResponse(_ResponseModel):
    analysis_family: str
    dim: int
    normalization: str
    analyzed_at: str


class ClassifierScoreDetailResponse(ClassifierScoreSummaryResponse):
    probabilities: dict[str, float]
    feature_set: str
    feature_names: list[str]
    positive_label: str
    analyzed_at: str


class TrackSummaryResponse(_ResponseModel):
    track_id: int
    catalog_uuid: str
    track_uuid: str
    file_path: str
    file_size_bytes: int
    audio_format: str | None
    sample_rate_hz: int | None
    bit_rate_bps: int | None
    bit_depth: int | None
    title: str | None
    artist: str | None
    album: str | None
    tag_bpm: float | None
    tag_key: str | None
    sonara_bpm: float | None
    sonara_key_camelot: str | None
    maest_genres: list[MaestGenreResponse]
    audio_duration_seconds: float | None
    liked: bool
    analysis_coverage: AnalysisCoverageResponse
    classifier_scores: list[ClassifierScoreSummaryResponse]


class TrackDetailResponse(TrackSummaryResponse):
    file: FileTechnicalResponse
    file_tags: FileTagsResponse | None
    sonara_core: SonaraCoreResponse | None
    sheetsage2_features: SheetSage2Features | None
    maest: MaestResponse | None
    embeddings: list[EmbeddingSummaryResponse]
    classifier_scores_detail: list[ClassifierScoreDetailResponse]


class TrackPreviewInfoResponse(_ResponseModel):
    duration_seconds: float | None = Field(allow_inf_nan=False, gt=0)


class TrackPageResponse(_ResponseModel):
    items: list[TrackSummaryResponse]
    total: int
    limit: int
    offset: int


class LibrarySummaryResponse(_ResponseModel):
    tracks: int
    sonara: int
    maest_analysis: int
    maest_embedding: int
    mert_v2: int
    sheetsage2: int
    muq: int
    mulan: int
    clap: int
    liked: int
    classifiers: int
    sonara_bpm_min: float | None = None
    sonara_bpm_max: float | None = None
    sonara_bpm_range_none: bool = False


class AnalysisResetResponse(_ResponseModel):
    feature_rows_deleted: int
    embedding_rows_deleted: int
    classifier_rows_deleted: int


class ClearLibraryResponse(_ResponseModel):
    tracks_deleted: int
    feature_rows_deleted: int
    embedding_rows_deleted: int
    classifier_rows_deleted: int


class TrackDeleteResponse(_ResponseModel):
    track_id: int


class GenreTagApplyResultResponse(_ResponseModel):
    catalog_uuid: str
    track_id: int
    track_uuid: str
    file_path: str
    tags: dict[str, str]
    status: Literal["applied", "skipped", "failed"]
    message: str
    error: str | None = None


class SimilaritySearchResultResponse(_ResponseModel):
    track: TrackSummaryResponse
    score: float
    score_breakdown: dict[str, float] | None = None


class DjSetClassifierRangeResponse(_ResponseModel):
    classifier_key: str
    low: float
    high: float


class DjSetStageResponse(_ResponseModel):
    key: str
    share: float
    intensity_start: float
    intensity_end: float
    bpm_start: float
    bpm_end: float
    key_step: int | None
    key_flip: bool
    classifiers: list[DjSetClassifierRangeResponse]


class DjSetPresetResponse(_ResponseModel):
    key: str
    stages: list[DjSetStageResponse]


class DjSetFunnelStageResponse(_ResponseModel):
    key: str
    remaining: int


class DjSetSlotResponse(_ResponseModel):
    slot: int
    stage: str
    drop_entry: bool
    pinned: bool
    track: TrackSummaryResponse
    # The track's intensity inside the candidate pool, calm 0 to dense 1.
    score: float
    score_breakdown: dict[str, float]
    out_of_tolerance: bool


class DjSetAuditResponse(_ResponseModel):
    transitions: int
    out_of_tolerance: int
    worst_slot: int | None


class DjSetBuildResponse(_ResponseModel):
    seed: int
    preset: str
    # The stages the build ran on, after the request's own were applied.
    stages: list[DjSetStageResponse]
    funnel: list[DjSetFunnelStageResponse]
    # Why no set could be built; ``slots`` is then empty and the funnel says where.
    failure: str | None
    slots: list[DjSetSlotResponse]
    audit: DjSetAuditResponse
    elapsed_seconds: float


class ClusterMapFacetResponse(_ResponseModel):
    key: str
    label: str
    weight: float = Field(ge=0)
    description: str
    explained_variance: list[float]


class ClusterMapDescriptorResponse(_ResponseModel):
    key: str
    facet: int = Field(ge=0)
    label: str
    unit: str
    note: str
    weight: float = Field(ge=0, le=1)
    library_quantiles: list[float | None]


class ClusterMapRingResponse(_ResponseModel):
    percentile: int
    distance: float


class ClusterMapReferenceResponse(_ResponseModel):
    centre: list[float | None]
    core_distance: float = Field(ge=0)
    rings: list[ClusterMapRingResponse]
    facet_rings: list[list[ClusterMapRingResponse]]
    facet_correlation: list[list[float]]


class ClusterMapEvidenceResponse(_ResponseModel):
    distance: float | None
    percentile: float | None = Field(ge=0, le=100)
    # Against a fixed sample of the tracks the model could have returned.
    pool_percentile: float | None = Field(ge=0, le=100)
    facet_distance: list[float | None]
    facet_percentile: list[float | None]
    pool_facet_percentile: list[float | None]
    facet_share: list[float]
    contribution: list[float]
    delta: list[float | None]
    rarity: list[float | None]
    angle: float
    focus: float = Field(ge=0)
    nearest_reference_id: int | None
    nearest_distance: float | None


class ClusterMapCurvesResponse(_ResponseModel):
    duration: float | None
    energy: list[float]
    energy_hop: float
    loudness: list[float]
    loudness_hop: float
    tempo_times: list[float]
    tempo_values: list[float]
    segments: list[tuple[float, float, float]]
    mode_runs: list[tuple[float, float, bool]]


class ClusterMapPointResponse(_ResponseModel):
    track: TrackSummaryResponse
    seed: bool
    rank: int | None
    # Unbounded: float error can push a cosine past 1 by about 1e-10.
    similarity: float | None
    values: list[float | None]
    scores: list[float | None]
    evidence: ClusterMapEvidenceResponse
    tonic: str
    tonic_mode: str
    key_camelot: str | None
    key_confidence: float | None
    bpm_confidence: float | None
    curves: ClusterMapCurvesResponse | None


class ClusterMapPreservationResponse(_ResponseModel):
    median: float | None
    mean: float | None
    p: float | None
    q: float | None


class ClusterMapGradientBinResponse(_ResponseModel):
    first: int
    last: int
    facet_percentile: list[float | None]
    percentile: float | None


class ClusterMapShiftResponse(_ResponseModel):
    descriptor: int
    median: float
    same_side: float
    p: float
    toward_library: bool


class ClusterMapSummaryResponse(_ResponseModel):
    candidate_count: int = Field(ge=0)
    depth: int = Field(ge=0)
    preservation: list[ClusterMapPreservationResponse]
    pool_size: int = Field(ge=0)
    pool_count: int = Field(ge=0)
    pool_preservation: list[ClusterMapPreservationResponse]
    gradient: list[ClusterMapGradientBinResponse]
    shifts: list[ClusterMapShiftResponse]
    rank_correlation: float | None
    facet_rank_correlation: list[float | None]


class ClusterMapResponse(_ResponseModel):
    """The exact model ranking explained by SONARA alone around its references.

    Scales come from a fixed library sample, never from the returned tracks.
    Percentiles describe the library or the model's pool, never a probability
    of a musical match; unmeasured descriptors stay null.
    """

    catalog_uuid: str
    analysis_family: Literal["maest", "mert_v2", "sheetsage2", "muq", "mulan", "clap"]
    layer: int | None
    blend_layer: int | None
    library_similarity: float
    background_count: int = Field(ge=0)
    library_count: int = Field(ge=0)
    facets: list[ClusterMapFacetResponse]
    descriptors: list[ClusterMapDescriptorResponse]
    reference: ClusterMapReferenceResponse
    points: list[ClusterMapPointResponse]
    summary: ClusterMapSummaryResponse


class ClusterMapBandsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    track_ids: Annotated[list[TrackId], _unique] = Field(min_length=1, max_length=16)


class ClusterMapBandsResponse(_ResponseModel):
    track_id: int
    track_uuid: str
    hop_seconds: float
    bands: list[list[float]]


class EmbeddingLayerCountResponse(_ResponseModel):
    layer: int = Field(ge=1, le=max(layers.count for layers in EMBEDDING_LAYERS.values()))
    track_count: int = Field(ge=0)
    label: str | None
    source: str | None


class EmbeddingLayerBlendResponse(_ResponseModel):
    layer: int = Field(ge=1)
    blend_layer: int = Field(ge=1)
    track_count: int = Field(ge=0)


class EmbeddingLayersResponse(_ResponseModel):
    catalog_uuid: str
    family: str
    default_layer: int = Field(ge=1)
    note: str | None
    layers: list[EmbeddingLayerCountResponse]
    blends: list[EmbeddingLayerBlendResponse]
