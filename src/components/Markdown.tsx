import { parseBlocks, parseInline, type Block } from "../lib/markdown";
import { openUrl } from "./portActions";

/** AI aracının yanıtı, biçimiyle. */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      {parseBlocks(text).map((block, at) => (
        <BlockView key={at} block={block} />
      ))}
    </div>
  );
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case "code":
      return <pre>{block.text}</pre>;
    case "rule":
      return <hr />;
    case "heading":
      return (
        <p className="md-heading">
          <Line text={block.lines[0]} />
        </p>
      );
    case "quote":
      return (
        <blockquote>
          <Line text={block.lines.join("\n")} />
        </blockquote>
      );
    case "text":
      return (
        <p>
          <Line text={block.lines.join("\n")} />
        </p>
      );
    case "list":
      return (
        <ul>
          {block.items.map(({ mark, depth, text }, at) => (
            <li key={at} style={{ marginLeft: `${depth * 1.2}em` }}>
              <span aria-hidden={mark === "•" ? true : undefined}>{mark}</span>
              <div>
                <Line text={text} />
              </div>
            </li>
          ))}
        </ul>
      );
    case "table":
      return (
        <div className="md-table">
          <table>
            <thead>
              <tr>
                {block.head.map((cell, at) => (
                  <th key={at}>
                    <Line text={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, at) => (
                <tr key={at}>
                  {row.map((cell, column) => (
                    <td key={column}>
                      <Line text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

function Line({ text }: { text: string }) {
  return parseInline(text).map((part, at) => {
    switch (part.kind) {
      case "code":
        return <code key={at}>{part.text}</code>;
      case "bold":
        // Kalının içinde kod sık geçiyor: **`dosya.ts`**.
        return (
          <strong key={at}>
            <Line text={part.text} />
          </strong>
        );
      case "italic":
        return <em key={at}>{part.text}</em>;
      case "link":
        return (
          <button
            key={at}
            type="button"
            className="md-link"
            title={part.url}
            onClick={() => openUrl(part.url)}
          >
            {part.text}
          </button>
        );
      default:
        return part.text;
    }
  });
}
