import type { ReactNode } from 'react';

function renderInline(line: string): ReactNode[] {
  const tokens = line.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|https?:\/\/[^\s)<>]+)/g);
  return tokens.map((tok, i) => {
    if (!tok) return null;
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return <strong key={i}>{tok.slice(2, -2)}</strong>;
    }
    if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
      return <em key={i}>{tok.slice(1, -1)}</em>;
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          style={{
            background: '#f1f5f9',
            padding: '1px 4px',
            borderRadius: 4,
            fontSize: '0.92em',
          }}
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (/^https?:\/\//i.test(tok)) {
      return (
        <a
          key={i}
          href={tok}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: '#0f766e', textDecoration: 'underline', wordBreak: 'break-all' }}
        >
          {tok}
        </a>
      );
    }
    return <span key={i}>{tok}</span>;
  });
}

export function AgentMarkdown({ text }: { text: string }) {
  if (!text) return null;
  const lines = text.split('\n');
  return (
    <div style={{ display: 'grid', gap: 3 }}>
      {lines.map((raw, idx) => {
        const line = raw.trimEnd();
        if (!line.trim()) return <div key={idx} style={{ height: 4 }} />;
        const heading = line.match(/^(#{1,3})\s+(.+)$/);
        if (heading) {
          return (
            <div
              key={idx}
              style={{
                fontWeight: 700,
                fontSize: heading[1].length === 1 ? '1.05em' : '0.98em',
                marginTop: idx > 0 ? 4 : 0,
              }}
            >
              {renderInline(heading[2])}
            </div>
          );
        }
        const bullet = line.match(/^\s*(?:[-•*]|\d+\.)\s+(.+)$/);
        if (bullet) {
          return (
            <div key={idx} style={{ display: 'flex', gap: 6, paddingLeft: 2 }}>
              <span aria-hidden="true" style={{ color: '#0f766e', flexShrink: 0 }}>
                •
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>{renderInline(bullet[1])}</span>
            </div>
          );
        }
        return <div key={idx}>{renderInline(line)}</div>;
      })}
    </div>
  );
}
