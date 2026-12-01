import en from '../en/translation.json';
import fr from '../fr/translation.json';

const modelTranslationKeys = [
  'com_ui_admin_models_title',
  'com_ui_admin_models_desc',
  'com_ui_admin_model_key_required',
  'com_ui_admin_model_created',
  'com_ui_admin_model_create_error',
  'com_ui_admin_model_saved',
  'com_ui_admin_model_save_error',
  'com_ui_admin_model_delete_confirm',
  'com_ui_admin_model_deleted',
  'com_ui_admin_model_delete_error',
  'com_ui_admin_model_key',
  'com_ui_admin_model_quality',
  'com_ui_admin_model_cost',
  'com_ui_admin_model_capabilities',
  'com_ui_admin_model_desc_en',
  'com_ui_admin_model_desc_fr',
  'com_ui_admin_model_rag_llm_code',
  'com_ui_admin_model_load_error',
  'com_ui_admin_model_empty',
  'com_ui_admin_model_metadata_title',
  'com_ui_admin_model_metadata_desc',
  'com_ui_admin_model_metadata_save_note',
  'com_ui_admin_model_metadata_preview',
  'com_ui_admin_model_metadata_no_badges',
  'com_ui_admin_model_metadata_none',
  'com_ui_admin_model_metadata_outside_catalogue',
  'com_ui_admin_model_metadata_add_title',
  'com_ui_admin_model_metadata_add_desc',
  'com_ui_admin_model_metadata_key_placeholder',
  'com_ui_admin_model_metadata_add',
  'com_ui_admin_model_metadata_key_exists',
  'com_ui_admin_model_metadata_cost_help',
  'com_ui_admin_model_metadata_advanced',
  'com_ui_admin_model_metadata_rag_help',
  'com_ui_admin_model_metadata_discard',
  'com_ui_admin_model_metadata_clear',
  'com_ui_admin_model_metadata_remove',
  'com_ui_admin_model_policy_tab_metadata',
  'com_ui_admin_model_billing_title',
  'com_ui_admin_model_billing_desc',
  'com_ui_admin_model_billing_scope',
  'com_ui_admin_model_billing_model',
  'com_ui_admin_model_billing_multiplier',
  'com_ui_admin_model_billing_model_hint',
  'com_ui_admin_model_billing_current_multiplier',
  'com_ui_admin_model_billing_action',
  'com_ui_admin_model_billing_invalid',
  'com_ui_admin_model_billing_saved',
  'com_ui_admin_model_billing_save_error',
  'com_ui_admin_model_billing_empty',
  'com_ui_admin_model_billing_load_error',
] as const;

describe('admin model translations', () => {
  it('defines English and French strings for the model metadata and billing surface', () => {
    for (const key of modelTranslationKeys) {
      expect(en[key]).toBeTruthy();
      expect(fr[key]).toBeTruthy();
      expect(fr[key]).not.toBe(en[key]);
    }
  });
});
