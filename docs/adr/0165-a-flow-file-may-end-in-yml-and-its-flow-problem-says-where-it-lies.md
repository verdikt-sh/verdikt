---
status: accepted
---

# 0165 — A flow file may end in `.yml`, and its flow problem says where in the file it lies

A flow written by hand fails in ways the user cannot see: a file named `ship.yml` was never read, a misspelt key such as `stpes` was dropped and left a flow with no step, and a file the YAML parser refused showed only "The YAML is not valid." with no line.

This partly replaces ADR-0164, at "A flow is one YAML file" (the file is `<name>.yaml` or `<name>.yml`, and a name with a space is a problem) and at "An invalid file is listed with its problem" (the problem now says where it is), and ADR-0163, at "kept to `.yaml` files" (the watch keeps `.yaml` and `.yml` files); the rest of both stands.

**Both extensions are read, never both at once.** A flow file is `<name>.yaml` or `<name>.yml`, in every flow folder, the organisation plugin's included, and the watch of a flow folder keeps both. When a folder holds both files of one name, the flow is listed once, with the problem "Both `<name>.yaml` and `<name>.yml` exist. Keep one.", no step, and the `.yaml` file as the one Open in shows. The list marks a flow whose file ends in `.yml`.

**A file says everything it holds.** The flow and each skill step are read as closed maps: a key the format does not have is a problem, "Unknown key `stpes`.", followed by "Did you mean `steps`?" when one known key is at most two edits away. A step's `then` is checked under its own name. A name with a space, which cannot be typed after `/`, is a problem that suggests the name with dashes.

**A flow problem has a place.** The problem of a flow file carries its reason, the parser's cause for a YAML error, and its place: the line, the column for a YAML error only, and an excerpt of two lines around it with the faulty part marked. The list shows one line, "Line 3: unknown key stpes. Did you mean steps?"; the detail of a flow whose problem is not a step's shows a Problem card, with the file, the line and the excerpt, instead of its defaults and steps. A problem with no place (a name with a space, two files of one name, no step) names the file alone. A missing skill or a step of an unknown type stays on its step, as before: the flow problem of a step carries the step it is on, which is how the detail tells it from a problem of the file. Fixing the file refreshes both, as the watch already does.

Set aside: dropping unknown keys, which is how `stpes` turned into a flow with no step; reading only `.yaml` and calling a `.yml` file a problem, which would refuse the extension many YAML tools write by default; picking one of the two files when both exist, which would run a flow the user may not be editing; a column for every problem, which says nothing more than the marked key does.
