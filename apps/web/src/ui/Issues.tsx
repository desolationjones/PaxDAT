import { validateDoc } from '@paxdat/core';
import { useMemo } from 'react';
import { useEditor } from '../session';

/** Validation results for the current project. Errors block saving. */
export const Issues = () => {
  const { doc, entry } = useEditor();
  const issues = useMemo(() => validateDoc(doc), [doc]);
  if (!issues.length && !entry.loadIssues.length) return <p className="ok small">No problems found.</p>;
  return (
    <ul className="issues">
      {entry.loadIssues.map((m, i) => (
        <li key={'l' + i} className="error">{m}</li>
      ))}
      {issues.map((i, k) => (
        <li key={k} className={i.level}>
          <b>{i.where}</b> {i.message}
        </li>
      ))}
    </ul>
  );
};
