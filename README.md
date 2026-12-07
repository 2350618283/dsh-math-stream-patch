# DSH math stream compatibility patch

A Host-only DSH bundle for the mixed multiline display-math form whose opening `$$` shares a line with `\begin{…}` and whose closing `$$` shares a later line with `\end{…}`.

## Behavior

The plugin listens to `llm/stream` for ordinary session replies. A complete matched formula changes only its two delimiter pairs:

```tex
$$\begin{aligned}
x&=1\\
&=2
\end{aligned}$$
```

becomes the equally long, already-supported form:

```tex
\[\begin{aligned}
x&=1\\
&=2
\end{aligned}\]
```

Both delimiter pairs occupy two characters, so source offsets and every non-delimiter character stay unchanged. DSH continues to use its existing micromark, standard `math` nodes, KaTeX renderer and TeX copy behavior.

Every incoming text delta is forwarded unchanged, so live output is never delayed and an abort cannot hide buffered prose. Only the authoritative `block-end.block.text` is normalized for the durable message and settled Markdown rendering. A delta-only stream without `block-end` therefore passes through unchanged rather than risking text loss.

## Scope and limitations

- Applies only to newly generated model replies carrying a DSH `sessionId` and no auxiliary `purpose`.
- Existing session history is not rewritten. Session titles, compaction, summaries and hand-built non-session model calls are excluded.
- The normalized delimiters become part of the new reply's durable session text and therefore of subsequent model context.
- Fenced code, inline code, indented code, escaped or isolated dollars, canonical `$$` blocks, single-line formulas, reasoning, tool arguments, usage and replay metadata are not changed.
- Matching is conservative around Markdown flow prefixes, environments and incomplete input. Invalid or unfinished candidates remain unchanged.
- The bundle does not modify ASAR files, add model requests, send data elsewhere, or bundle KaTeX, micromark or React.

## Usage

1. Open **Plugins**, choose **Add plugin**, and provide this package directory's absolute path.
2. Choose **Enable now** if DSH offers it. Once enabled, the patch works automatically on subsequent replies; there is no configuration or manual trigger.
3. To restore official behavior, disable the **Math stream compatibility** bundle or its `math-stream-patch` component row. This affects only subsequently generated replies and never rewrites saved messages. Restart DSH first if the Plugins page requests a restart.

## Development

The runtime has no package dependencies or build step. Run the local tests with Node.js 24:

```sh
node --test --test-isolation=none
```
