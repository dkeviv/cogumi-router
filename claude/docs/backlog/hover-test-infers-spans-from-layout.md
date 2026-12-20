---
worth: yes
where: test/band-hover.test.mjs:21
added: 2026-12-13
---
# the hover test finds spans by absolute position

It recognizes the hover controls by `position: absolute` and reads `left`, so a layout change breaks it without a change
in behavior. Have the band model return the hover spans as data and test that.
