const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, writeFileSync, rmSync, rmdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { collectSourceUsage, isKeyUsed } = require('./check-unused-i18n-keys');

test('finds dynamic key families after unrelated templates and static localization calls', () => {
  const directory = mkdtempSync(join(tmpdir(), 'nova-i18n-usage-'));
  const file = join(directory, 'fixture.tsx');
  try {
    writeFileSync(
      file,
      [
        'const style = `${width}%`;',
        "localize('com_ui_processing_time_started_at');",
        'localize(`com_ui_processing_time_outcome_${span.outcome}`);',
        'const label = `${name}: ${duration}`;',
        "localize('com_ui_command_center_daily_refresh_status');",
        'localize(`com_ui_command_center_job_status_${dailyJob.status}`);',
        'localize(`com_agents_visual_mode_${mode}`);',
      ].join('\n'),
    );
    const usage = collectSourceUsage([file]);
    for (const key of [
      'com_ui_processing_time_started_at',
      'com_ui_processing_time_outcome_blocked',
      'com_ui_processing_time_outcome_success',
      'com_ui_command_center_job_status_dead_letter',
      'com_ui_command_center_job_status_running',
      'com_agents_visual_mode_compact',
    ]) {
      assert.equal(isKeyUsed(key, usage), true, key);
    }
    for (const key of [
      'com_ui_processing_time_other',
      'com_ui_command_center_hidden_widgets',
      'com_agents_visual_mode_compact.extra',
    ]) {
      assert.equal(isKeyUsed(key, usage), false, key);
    }
  } finally {
    rmSync(file, { force: true });
    rmdirSync(directory);
  }
});
