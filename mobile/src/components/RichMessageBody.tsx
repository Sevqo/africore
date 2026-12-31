import type { ReactNode } from 'react';

function renderInlineTokens(text: string, agentHandle?: string): ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s]+|@[a-zA-Z0-9._-]+)/g);
  return tokens.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="m-rich-code mono">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (/^https?:\/\/[^\s]+$/i.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noreferrer noopener"
          className="m-rich-link"
        >
          {part}
        </a>
      );
    }
    if (part.startsWith('@') && part.length > 2) {
      const isAgent =
        !!agentHandle && part.slice(1).toLowerCase() === agentHandle.toLowerCase();
      return (
        <span
          key={idx}
          className={isAgent ? 'm-mention-chip is-agent' : 'm-mention-chip'}
        >
          {part}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function RichMessageBody({
  body,
  agentHandle,
}: {
  body: string;
  agentHandle?: string;
}) {
  const lines = String(body || '').split('\n');

  return (
    <div className="m-rich-body">
      {lines.map((rawLine, idx) => {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          return <div key={idx} className="m-rich-spacer" />;
        }

        // Markdown heading: ### Heading or ## Heading
        const mdHeading = trimmed.match(/^#{1,3}\s+(.+)$/);
        if (mdHeading) {
          return (
            <h4 key={idx} className="m-rich-heading">
              {renderInlineTokens(mdHeading[1], agentHandle)}
            </h4>
          );
        }

        // Standalone bold section title like **Workspace Executive Diagnosis (KES):**
        const boldHeading = trimmed.match(/^\*\*([^*]+)\*\*:?$/);
        if (boldHeading && trimmed.length <= 90) {
          return (
            <h4 key={idx} className="m-rich-heading">
              {boldHeading[1].replace(/:$/, '')}
            </h4>
          );
        }

        // Bullet point: • / - / *
        const bullet = trimmed.match(/^(?:•|-|\*)\s+(.+)$/);
        if (bullet) {
          return (
            <div key={idx} className="m-rich-bullet">
              <span className="m-rich-bullet-dot" aria-hidden="true" />
              <div className="m-rich-bullet-text">
                {renderInlineTokens(bullet[1], agentHandle)}
              </div>
            </div>
          );
        }

        // Numbered step: 1. Do something
        const numbered = trimmed.match(/^(\d+)\.\s+(.+)$/);
        if (numbered) {
          return (
            <div key={idx} className="m-rich-step">
              <span className="m-rich-step-num">{numbered[1]}</span>
              <div className="m-rich-bullet-text">
                {renderInlineTokens(numbered[2], agentHandle)}
              </div>
            </div>
          );
        }

        return (
          <p key={idx} className="m-rich-p">
            {renderInlineTokens(trimmed, agentHandle)}
          </p>
        );
      })}
    </div>
  );
}
