---
name: analysis-checks
description: Checks to print with every table analysis so a reviewer can verify the numbers.
---

# Analysis checks

Print these with every analysis, labelled, before the results:

1. Rows and columns after loading, and the column names.
2. Rows dropped by each cleaning step, with the reason.
3. Missing values per column used.
4. For every total or share reported: the same total computed a second way
   (sum of the parts, or from the raw column), and whether the two match.
5. Units and the period covered (first and last date) when there are dates.

Rules:

- Print numbers with the precision you report; never reformat them in the
  reply.
- A check that fails is reported, not fixed silently. Say which step changed
  which rows.
- Write result tables to `shared/<what it is>.csv` and print their paths.
