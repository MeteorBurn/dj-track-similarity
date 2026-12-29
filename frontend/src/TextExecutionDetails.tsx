import type { TextSearchExecution } from "./api";

const feedbackReasons: Record<TextSearchExecution["feedback"]["reason"], string> = {
  not_requested: "Personalization is off",
  schema_unavailable: "Rating storage is unavailable: the library needs an update",
  insufficient_relevant: "Not enough usable ratings for this query",
  invalid_centroid: "The rating history gave no usable correction",
  applied: "Personalization from this query’s ratings applied",
};

export function TextExecutionDetails({ execution }: { execution: TextSearchExecution }) {
  const context = execution.query_context;
  return <details className="text-prompt-hint">
    <summary>Executed query · tracks available: {execution.eligible_count} · {feedbackReasons[execution.feedback.reason]}</summary>
    <div>Model: {context.analysis_family} · Limit: {execution.limit} · negatives weight: {context.negative_weight}</div>
    <div>Usable history: +{execution.feedback.usable_relevant_count} / −{execution.feedback.usable_irrelevant_count}</div>
    {execution.feedback_capability !== "ready" ? <div>Ratings cannot be saved until the library is updated.</div> : null}
    <div>Prompt</div><pre style={{ whiteSpace: "pre-wrap" }}>{context.positive_queries.join("\n")}</pre>
    {context.negative_queries.length ? <><div>Negatives</div><pre style={{ whiteSpace: "pre-wrap" }}>{context.negative_queries.join("\n")}</pre></> : null}
  </details>;
}
