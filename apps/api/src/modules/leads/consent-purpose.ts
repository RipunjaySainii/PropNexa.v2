import { BRAND, CONSENT_LANGUAGES, type ConsentLanguage } from '@propnexa/shared';

const CONTEXT_PREFIX = 'PROJECT_CONSENT:';

const PURPOSE_TEXT: Record<ConsentLanguage, string> = {
  en: [
    `1. I consent to ${BRAND.name} sharing my name, phone number and optional email with the builder and its authorised representatives for follow-up on this project enquiry.`,
    '2. I consent to being contacted by the referring partner and the builder about this project.',
    `3. I understand this consent is verified by OTP under DPDP notice version dpdp-v1.0 and can be withdrawn by contacting ${BRAND.name} support.`,
  ].join('\n'),
  hi: [
    '1. मैं इस प्रोजेक्ट पूछताछ के फॉलो-अप के लिए अपना नाम, फ़ोन नंबर और वैकल्पिक ईमेल बिल्डर और उसके अधिकृत प्रतिनिधियों के साथ साझा करने की सहमति देता/देती हूँ।',
    '2. मैं इस प्रोजेक्ट के संबंध में रेफ़र करने वाले पार्टनर और बिल्डर द्वारा संपर्क किए जाने की सहमति देता/देती हूँ।',
    `3. मैं समझता/समझती हूँ कि यह सहमति DPDP नोटिस संस्करण dpdp-v1.0 के अंतर्गत OTP से सत्यापित है और ${BRAND.name} सहायता से संपर्क करके वापस ली जा सकती है।`,
  ].join('\n'),
};

export function consentContextType(language: ConsentLanguage): string {
  return `${CONTEXT_PREFIX}${language}`;
}

export function parseConsentLanguage(contextRefType: string | null): ConsentLanguage | null {
  if (!contextRefType || !contextRefType.startsWith(CONTEXT_PREFIX)) return null;
  const suffix = contextRefType.slice(CONTEXT_PREFIX.length);
  return (CONSENT_LANGUAGES as readonly string[]).includes(suffix)
    ? (suffix as ConsentLanguage)
    : null;
}

export function consentPurposeText(language: ConsentLanguage): string {
  return PURPOSE_TEXT[language];
}
