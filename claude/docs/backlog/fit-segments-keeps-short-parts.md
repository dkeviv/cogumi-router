---
worth: later
where: lib/ui/model/band.mjs:110
added: 2026-11-18
---
# `fitSegments` cannot shorten a segment of short parts

It cuts one part, and only when that part is longer than the overflow. A route made of short words is drawn whole:
reproduced on 2026-12-15 with three parts of 5 columns in a width of 6, which came back 15 wide.

Unknown: whether any surface gets this narrow; it takes a window of about 14 columns.
