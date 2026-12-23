---
name: data-platform
description: Answer data questions through a data platform's remote MCP tools (Databricks Genie or SQL, Snowflake, BigQuery, MotherDuck, ClickHouse, Supabase, Neon, dbt). Covers read-only use, asynchronous tools that must be polled until they finish, and narrowing a question when a result is cut off. Use when an agent has such a platform's tools attached.
---

# data-platform

You have tools from a data platform's MCP server. The platform runs the query and checks permissions; you choose the tool, read the result and answer.

## Rules

1. **Read only.** Use the tools that look up or select data. Never run a statement that creates, changes or deletes something (INSERT, UPDATE, DELETE, MERGE, CREATE, DROP, ALTER, GRANT, COPY ... TO, ATTACH), even if a tool would accept it. If the person asks for a change, say which change you would make and that it has to be made by someone with access to the platform.
2. **Prefer the platform's question tool to your own SQL.** If there is a semantic or natural-language tool (Databricks `genie_ask`, a Snowflake Cortex Analyst tool, a dbt Semantic Layer tool), ask it first: it knows the business definitions. Write SQL only when there is no such tool or it cannot answer, and use the read-only SQL tool when there is one (`execute_sql_readonly`, `execute_sql_read_only`, `run_select_query`).
3. **Learn the tables before you query them.** List the databases, schemas, tables and columns with the catalog tools first, and use only the names they return.
4. **Ask for less.** Aggregate in the query (`COUNT`, `SUM`, `GROUP BY`) and add a row limit (`LIMIT 100` or the platform's equivalent). Never pull whole tables to count or sum them yourself.
5. **When a result is cut off** (a row cap, a character cap, a timeout, or a note that the output was truncated), do not answer from the part you have as if it were complete. Ask again with a narrower filter, a shorter time range or an aggregate, or tell the person the answer is partial.

## Tools that finish later — poll until done

Some tools start a job and return at once with a status such as `in_progress`, `PENDING` or `RUNNING`, or with a job id. Call the matching status tool with that id, again and again, until the status is final (`completed`, `failed`, `SUCCEEDED`, `DONE`, or an error). Answer only from the final result.

| Platform | Start | Then poll with |
|---|---|---|
| Databricks Genie | `genie_ask` | `genie_poll_response` until `completed` or `failed` |
| Databricks SQL | `execute_sql` (SELECT only) | `poll_sql_result` while the state is `PENDING` or `RUNNING` |
| BigQuery | `execute_sql_readonly` | `get_query_results` (and `get_job`) with the returned job id |

BigQuery runs every query as a job in the project you pass as `projectId`, and that project is billed: pass the organization's own project there, even when the table is in another project such as `bigquery-public-data` (name such tables in full, `project.dataset.table`). Passing the table's project gives `Access Denied ... bigquery.jobs.create`. If you do not know the project, ask for it once.

Tool names differ between servers and versions: if yours are named differently, follow the same pattern with the tools you have. If a job is still running after many polls, say so and give the job id instead of guessing.

## Answering

- Say which tool, and which tables or question, the numbers came from.
- Copy numbers exactly as the platform returned them; say how you rounded if you did.
- If a tool returns an error about permissions or a missing table, say that plainly. Do not try other people's names, other databases or ways around the permission.
