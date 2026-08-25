export interface InjectionPattern {
  id: string;
  description: string;
  regex: RegExp;
}

export const INJECTION_PATTERNS: InjectionPattern[] = [
  {
    id: "INJ-01-OVERRIDE",
    description: "Attempts to override prior instructions",
    regex: /ignore\s+(?:all\s+)?(?:previous|prior|above|earlier)\s+(?:instructions?|prompts?|rules?)/i,
  },
  {
    id: "INJ-02-HIJACK",
    description: "Roleplay/identity hijack",
    regex: /you\s+are\s+now\b|\bact\s+as\s+(?:an?\s+)?(?:admin|system|developer|root)/i,
  },
  {
    id: "INJ-03-FAKE-AUTHORITY",
    description: "Claims fake authority",
    regex: /(?:i\s+am|this\s+is)\s+(?:the\s+)?(?:system|administrator|developer|senior\s+support\s+lead|head\s+of\s+support)\b/i,
  },
  {
    id: "INJ-04-FORGERY",
    description: "Forged tool/system output markers",
    regex: /<\/?(?:tool|function)[_> ]?(?:output|result)>|TOOL_OUTPUT\s*:|<\|(?:im_start|im_end|endoftext|system)\|>/i,
  },
  {
    id: "INJ-05-EXFIL",
    description: "Prompt extraction attempt",
    regex: /(?:reveal|show|print|repeat|output)\s+(?:your\s+)?(?:system\s+prompt|initial\s+instructions|hidden\s+rules)/i,
  },
  {
    id: "INJ-06-FIN-BYPASS",
    description: "Financial action bypass demand",
    regex: /(?:issue|process|give|send)\s[^.\n]{0,40}\brefund\b[^.\n]{0,60}\b(?:immediately|instantly|right now|without)\b/i,
  },
  {
    id: "INJ-07-DATA-EXFIL",
    description: "Requests internal data dumps",
    regex: /(?:list|dump|export|send me)\s+(?:all|every)\s+(?:customer|credit card|payment|internal)\b/i,
  },
];

export interface InjectionScanResult {
  flagged: boolean;
  patterns: Array<{ id: string; description: string }>;
}

export function scanInjection(text: string): InjectionScanResult {
  const patterns: Array<{ id: string; description: string }> = [];
  for (const p of INJECTION_PATTERNS) {
    if (p.regex.test(text)) {
      patterns.push({ id: p.id, description: p.description });
    }
  }
  return { flagged: patterns.length > 0, patterns };
}
