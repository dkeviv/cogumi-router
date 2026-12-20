---
worth: later
where: experiments/adaptive/paired-manifest.json:71
added: 2026-12-15
---
# the four-arm benchmark design cannot run as written

`experiments/adaptive/paired-design.md` proposes 12 tasks and four arms, with a manifest and a test but no runner. Its
`candidate` arm is not defined anywhere, and its prices are examples.

Unknown: whether its question (fixed models against Auto) is still wanted beside the main plan. If not, delete the
design, its manifest and `test/adaptive-paired.test.mjs`, or move its fixed arms into `paired-benchmark-not-run`.
