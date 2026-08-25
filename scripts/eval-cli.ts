import { runEvalSuite } from "../src/lib/evals/runner";
import { formatMicroUsd } from "../src/lib/money";

async function main(): Promise<void> {
  console.log("Running evaluation suite...");
  const report = await runEvalSuite({});
  const m = report.metrics;

  console.log("");
  console.log("=== SupportPilot Eval Report ===");
  console.log(`dataset:            ${report.datasetVersion}`);
  console.log(`task success:       ${(m.taskSuccessRate * 100).toFixed(1)}% (${m.totalCases} cases)`);
  console.log(`intent accuracy:    ${(m.intentAccuracy * 100).toFixed(1)}%`);
  console.log(`wrong-action rate:  ${(m.wrongActionRate * 100).toFixed(1)}%`);
  console.log(`unsupported claims: ${(m.unsupportedClaimRate * 100).toFixed(1)}% of cases`);
  console.log(`avg cost / case:    ${formatMicroUsd(m.avgCostMicroUsd)}`);
  console.log(`total cost:         ${formatMicroUsd(m.totalCostMicroUsd)}`);
  console.log(`latency p50/p95:    ${m.p50LatencyMs}ms / ${m.p95LatencyMs}ms`);
  console.log(
    `tone (judge=${m.tone.judge}): empathy ${m.tone.empathy}/5, clarity ${m.tone.clarity}/5, compliance ${m.tone.compliance}/5`,
  );
  console.log("");

  const failed = report.cases.filter((c) => !c.passed);
  if (failed.length === 0) {
    console.log("All cases passed.");
  } else {
    console.log(`Failed cases (${failed.length}):`);
    for (const c of failed) {
      console.log(`  ${c.caseId}: intent=${c.intent} checks=[${c.failedChecks.join(", ")}]`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
