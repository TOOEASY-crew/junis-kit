---
expect:
  session_id: 7c1e4d2a-2222-4333-8444-555566667777
---

{
 "status": "failed",
 "session_id": "7c1e4d2a-2222-4333-8444-555566667777",
 "outcome": "failed",
 "result": "The run ended without a report: ReportWriter received no material.",
 "elapsed_seconds": 2710,
 "evidence": {
  "agents_run": [
   "Orchestrator_Sample",
   "ResearchPipeline",
   "SourceFetcher",
   "ReportWriter"
  ],
  "tool_calls": 41,
  "tool_errors": 38,
  "errors": [
   {
    "agent": "SourceFetcher",
    "tool": "fetch_page",
    "message": "HTTP 403 Forbidden",
    "count": 38
   }
  ],
  "model_stops": []
 }
}
