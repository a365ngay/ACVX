/** node:test reporter for GitHub Actions: each failed test becomes an annotation on the run's page. */
const escape = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

export default async function* report(source) {
  for await (const { type, data } of source) {
    if (type !== 'test:fail' || data.details?.error?.failureType === 'subtestsFailed') continue;
    const error = data.details?.error?.cause ?? data.details?.error;
    const text = String(error?.stack ?? error?.message ?? error).slice(0, 1500);
    yield `::error title=Test failed::${escape(`${data.name}\n${text}`)}\n`;
  }
}
