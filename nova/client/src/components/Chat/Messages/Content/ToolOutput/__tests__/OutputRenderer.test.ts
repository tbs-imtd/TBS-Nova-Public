import {
  getM365ErrorLocalizationKey,
  getToolExecutionOutcome,
  isTerminalToolOutputError,
  isTimedOutToolOutput,
} from '../OutputRenderer';

describe('getM365ErrorLocalizationKey', () => {
  it.each([
    ['classification_caveat_denied', 'com_error_m365_classification_blocked'],
    ['mail_classification_missing', 'com_error_m365_mail_classification_invalid'],
    ['file_type_unsupported', 'com_error_m365_file_unsupported'],
    ['file_classification_malformed', 'com_error_m365_label_service_failed'],
    ['file_label_assignment_failed', 'com_error_m365_label_assignment_failed'],
    ['sharepoint_list_not_configured', 'com_error_m365_list_blocked'],
    ['sharepoint_list_confirmation_required', 'com_error_m365_list_confirmation_required'],
    ['sharepoint_list_item_stale', 'com_error_m365_list_conflict'],
    ['certified_drive_root_required', 'com_error_m365_container_blocked'],
    ['upload_replace_etag_mismatch', 'com_error_m365_document_conflict'],
    ['upload_rollback_failed', 'com_error_m365_document_operation_failed'],
    ['upload_url_not_allowed', 'com_error_m365_document_operation_failed'],
    ['copy_incomplete', 'com_error_m365_document_operation_failed'],
    ['excel_values_invalid', 'com_error_m365_document_operation_failed'],
  ])('maps %s to its bilingual message key', (errorCode, expectedKey) => {
    expect(getM365ErrorLocalizationKey(errorCode)).toBe(expectedKey);
  });

  it('does not localize unrelated tool errors', () => {
    expect(getM365ErrorLocalizationKey('unrelated_error')).toBeUndefined();
  });
});

describe('tool execution outcomes', () => {
  it.each([
    ['stdout:\nok\n', 'succeeded'],
    ['stdout:\nbefore failure\nexit_code: 17\n', 'failed'],
    ['stdout:\nstarted\ntimed_out: true\nexit_code: 124\n', 'timed_out'],
  ])('classifies persisted output %s as %s', (output, expected) => {
    expect(getToolExecutionOutcome(output)).toBe(expected);
  });

  it('treats failures and timeouts as terminal errors', () => {
    expect(isTerminalToolOutputError('exit_code: 2')).toBe(true);
    expect(isTerminalToolOutputError('timed_out: true\nexit_code: 124')).toBe(true);
    expect(isTimedOutToolOutput('timed_out: true\nexit_code: 124')).toBe(true);
  });
});
