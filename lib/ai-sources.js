// Which AI assistant sent a visitor (from the referring site or a utm tag such as
// ChatGPT's ?utm_source=chatgpt.com), and which AI bots read the site for a person
// who asked right then ("live") versus crawling to learn or index ("crawler").
const AI_SOURCES = [
  [/chatgpt|openai/i, 'ChatGPT'],
  [/claude/i, 'Claude'],
  [/perplexity/i, 'Perplexity'],
  [/gemini|bard\.google/i, 'Gemini'],
  [/copilot/i, 'Copilot'],
  [/meta\.ai/i, 'Meta AI'],
  [/mistral/i, 'Mistral Le Chat'],
  [/deepseek/i, 'DeepSeek'],
  [/grok/i, 'Grok'],
  [/you\.com/i, 'You.com'],
  [/phind/i, 'Phind'],
  [/duck\.ai/i, 'Duck.ai'],
];
// SQL regex that finds the same sources (Postgres ~*)
const AI_REFERRER_SQL = '(chatgpt|openai|claude|perplexity|gemini|bard\\.google|copilot|meta\\.ai|mistral|deepseek|grok|you\\.com|phind|duck\\.ai)';
const AI_TAG_SQL = '^(chatgpt|openai|claude|perplexity|gemini|copilot)';

const aiName = (referrerHost, campaign) => {
  for (const [re, name] of AI_SOURCES) if ((referrerHost && re.test(referrerHost)) || (campaign && re.test(campaign))) return name;
  return null;
};
const LIVE_AI = /user asked|OpenAI search|ChatGPT Agent/i;

module.exports = { aiName, AI_REFERRER_SQL, AI_TAG_SQL, LIVE_AI };
