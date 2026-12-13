import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publishFunctionalReview, runFunctionalReview } from './review-kit.ts';

const REPO = 'JaysonGalante/devaim';
const USAGE =
  'Run the review first: npm run review:functional -- <scenario>. Then publish it: npm run review:functional -- <scenario> --publish.';
const [scenarioName, action] = process.argv.slice(2);
if (!scenarioName) throw new Error(USAGE);

const { scenario } = (await import(`./scenarios/${scenarioName}.ts`)) as { scenario: Parameters<typeof runFunctionalReview>[0] };
const outputDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'review-output', scenarioName);
if (action === '--publish') publishFunctionalReview({ repo: REPO, issue: scenario.issue, outputDirectory });
else console.log(await runFunctionalReview(scenario, outputDirectory));
