import type { Problem } from '@/src/site/load';
import { Alert } from '../../ui';

/** Why `plainwrite.json` cannot be used, each reason at its place in the file. */
export function Problems({ problems }: { problems: readonly Problem[] }) {
  return (
    <Alert variant="error" heading="plainwrite.json cannot be used, so the project is read only">
      <ul>
        {problems.map((problem) => (
          <li key={`${problem.path} ${problem.message}`}>
            {problem.path ? <code>{problem.path}</code> : null}
            {problem.path ? ': ' : ''}
            {problem.message}
          </li>
        ))}
      </ul>
    </Alert>
  );
}
