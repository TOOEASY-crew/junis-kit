# Routing versus delivering a result

`transfer_to_agent` is for routing only. Do not design "write the result and hand it over in the same response".

- Gemini 3.7 and later write no body text in a response that calls `transfer_to_agent`; the result stays in thinking and the next agent receives empty input.
- To deliver a result from one agent to the next, use a SequentialAgent and `output_key`, and have the next agent read `{key}`.
- Keep transfer for choosing which agent answers the user.
