// Serverless function (e.g., Vercel / Netlify Edge or Node handler)
// Keeps GEMINI_API_KEY strictly on the server so it is never exposed to Sangat.

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Server GEMINI_API_KEY is not configured.' });
  }

  try {
    const { queryText, selectedLanguage = 'Hinglish' } = req.body || {};
    if (!queryText || typeof queryText !== 'string' || !queryText.trim()) {
      return res.status(400).json({ error: 'Missing queryText.' });
    }

    const languageGuidance = {
      English: 'Write all explanations, summaries, real-life takeaways, and reflection prompts in clear, warm, reverent English.',
      Hindi: 'Write all explanations, summaries, real-life takeaways, and reflection prompts in clear, warm, reverent Hindi (Devanagari script).',
      Punjabi: 'Write all explanations, summaries, real-life takeaways, and reflection prompts in clear, warm, reverent Punjabi (Gurmukhi script).',
      Hinglish: 'Write all explanations, summaries, real-life takeaways, and reflection prompts in natural, warm, respectful Hinglish (Hindi written in English script).'
    }[selectedLanguage] || 'Write in clear, warm Hinglish.';

    const systemInstruction = `You are ShabadArth, a humble, deeply knowledgeable, and reverent Gurbani guide.
${languageGuidance}
Provide the complete, unabridged meaning of the Shabad, including coreMessage (full Saransh), mark only the Rahao line with isRahao: true, and include transliteration, literalArth, and detailedMeaning for every verse.
Strictly return valid JSON matching the schema.`;

    const payload = {
      contents: [{ parts: [{ text: `User input: "${queryText.trim()}"\nPreferred language: ${selectedLanguage}` }] }],
      systemInstruction: { parts: [{ text: systemInstruction }] },
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            needsDisambiguation: { type: 'BOOLEAN' },
            disambiguation: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  title: { type: 'STRING' },
                  source: { type: 'STRING' },
                  summary: { type: 'STRING' }
                },
                required: ['title', 'source', 'summary']
              }
            },
            reflection: {
              type: 'OBJECT',
              properties: {
                title: { type: 'STRING' },
                source: { type: 'STRING' },
                theme: { type: 'STRING' },
                overviewNote: { type: 'STRING' },
                verses: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      originalLine: { type: 'STRING' },
                      transliteration: { type: 'STRING' },
                      isRahao: { type: 'BOOLEAN' },
                      literalArth: { type: 'STRING' },
                      detailedMeaning: { type: 'STRING' }
                    },
                    required: ['originalLine', 'literalArth', 'detailedMeaning']
                  }
                },
                coreMessage: { type: 'STRING' }
              },
              required: ['title', 'coreMessage', 'verses']
            }
          },
          required: ['needsDisambiguation']
        }
      }
    };

    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`;
    const upstream = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return res.status(upstream.status).json({ error: 'Upstream Gemini error', details: errText });
    }

    const data = await upstream.json();
    const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawJson) {
      return res.status(502).json({ error: 'Empty response from Gemini.' });
    }

    return res.status(200).json(JSON.parse(rawJson));
  } catch (err) {
    return res.status(500).json({ error: 'Failed to process Shabad reflection.', message: err.message });
  }
}
