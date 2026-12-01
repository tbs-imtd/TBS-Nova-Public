import { useMemo } from 'react';
import { Dropdown } from '@librechat/client';
import { useRecoilState, useRecoilValue } from 'recoil';

import type { TranslationKeys } from '~/hooks';

import { useLocalize } from '~/hooks';
import store from '~/store';

type LanguageOptionConfig = {
  value: string;
  displayCode?: string;
  labelKey?: TranslationKeys;
};

const languageOptionConfigs: readonly LanguageOptionConfig[] = [
  { value: 'af' },
  { value: 'eu' },
  { value: 'bg' },
  { value: 'ca' },
  { value: 'ar-EG' },
  { value: 'ar-JO' },
  { value: 'ar-KW' },
  { value: 'ar-LB' },
  { value: 'ar-QA' },
  { value: 'ar-AE' },
  { value: 'ar-MA' },
  { value: 'ar-IQ' },
  { value: 'ar-DZ' },
  { value: 'ar-BH' },
  { value: 'ar-LY' },
  { value: 'ar-OM' },
  { value: 'ar-SA' },
  { value: 'ar-TN' },
  { value: 'ar-YE' },
  { value: 'cs' },
  { value: 'nl-NL' },
  { value: 'en-AU' },
  { value: 'en-CA' },
  { value: 'en-IN' },
  { value: 'en-NZ' },
  { value: 'en-ZA' },
  { value: 'en-GB' },
  { value: 'en-US' },
  { value: 'et-EE' },
  { value: 'fi' },
  { value: 'fr-FR' },
  { value: 'gl' },
  { value: 'de-DE' },
  { value: 'el-GR' },
  { value: 'he' },
  { value: 'hu' },
  { value: 'is' },
  { value: 'it-IT' },
  { value: 'id' },
  { value: 'ja' },
  { value: 'ko' },
  { value: 'la' },
  { value: 'lv-LV' },
  { value: 'lt-LT' },
  { value: 'zh-CN', labelKey: 'com_nav_stt_lang_mandarin_chinese' },
  { value: 'zh-TW', labelKey: 'com_nav_stt_lang_taiwanese' },
  { value: 'zh-HK', labelKey: 'com_nav_stt_lang_cantonese' },
  { value: 'ms-MY', labelKey: 'com_nav_stt_lang_malaysian' },
  { value: 'no-NO' },
  { value: 'pl' },
  { value: 'xx-piglatin', labelKey: 'com_nav_stt_lang_pig_latin' },
  { value: 'pt-PT' },
  { value: 'pt-br', displayCode: 'pt-BR' },
  { value: 'ro-RO' },
  { value: 'ru' },
  { value: 'sr-SP', displayCode: 'sr' },
  { value: 'sk' },
  { value: 'es-AR' },
  { value: 'es-BO' },
  { value: 'es-CL' },
  { value: 'es-CO' },
  { value: 'es-CR' },
  { value: 'es-DO' },
  { value: 'es-EC' },
  { value: 'es-SV' },
  { value: 'es-GT' },
  { value: 'es-HN' },
  { value: 'es-MX' },
  { value: 'es-NI' },
  { value: 'es-PA' },
  { value: 'es-PY' },
  { value: 'es-PE' },
  { value: 'es-PR' },
  { value: 'es-ES' },
  { value: 'es-US' },
  { value: 'es-UY' },
  { value: 'es-VE' },
  { value: 'sv-SE' },
  { value: 'tr' },
  { value: 'zu' },
];

export default function LanguageSTTDropdown() {
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const [languageSTT, setLanguageSTT] = useRecoilState<string>(store.languageSTT);

  const languageOptions = useMemo(() => {
    const languageDisplayNames = new Intl.DisplayNames([lang], { type: 'language' });

    return languageOptionConfigs.map(({ value, displayCode, labelKey }) => ({
      value,
      label: labelKey
        ? localize(labelKey)
        : (languageDisplayNames.of(displayCode ?? value) ?? displayCode ?? value),
    }));
  }, [lang, localize]);

  const handleSelect = (value: string) => {
    setLanguageSTT(value);
  };

  const labelId = 'language-stt-dropdown-label';

  return (
    <div className="flex items-center justify-between">
      <div id={labelId}>{localize('com_nav_language')}</div>
      <Dropdown
        value={languageSTT}
        onChange={handleSelect}
        options={languageOptions}
        sizeClasses="[--anchor-max-height:256px]"
        testId="LanguageSTTDropdown"
        className="z-50"
        aria-labelledby={labelId}
      />
    </div>
  );
}
