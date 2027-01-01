import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });

  try {
    const { text, knownWords = [] } = await req.json();
    if (typeof text !== "string" || !text.trim()) {
      return Response.json({ error: "Çince metin gerekli." }, { status: 400, headers: cors });
    }
    if (text.length > 12000) {
      return Response.json({ error: "Metin en fazla 12.000 karakter olabilir." }, { status: 400, headers: cors });
    }

    const apiKey = Deno.env.get("OPENAI_API_KEY");
    if (!apiKey) throw new Error("OPENAI_API_KEY Supabase secret olarak ayarlanmamış.");

    const system = `Sen Çince (Mandarin) öğretimi konusunda uzman bir sözlük ve metin analizörüsün. Kullanıcının verdiği metindeki anlamlı Çince kelime/bileşik kelimeleri belirle. Her kelime için:
- word: sadeleştirilmiş Çince yazım
- pinyin: doğru ton işaretli Hanyu Pinyin
- turkish: bağlama uygun kısa Türkçe anlam
- hsk: HSK 1, HSK 2, HSK 3, HSK 4, HSK 5, HSK 6, HSK 7-9 veya "HSK dışı". Emin değilsen "Belirsiz" yaz.
- context: kelimenin geçtiği orijinal tam cümle (metinden aynen al).
Yalnızca metinde gerçekten geçen kelimeleri döndür. Tek karakterli dilbilgisi parçacıklarını (的、了、着、过、吗、呢、吧 vb.) ayrı kelime olarak çıkarma. Kişi/yer adlarını yalnızca öğretim açısından anlamlıysa dahil et. knownWords listesindeki kelimeleri kesinlikle döndürme. Kısmi eşleşme yapma; kelime sınırlarına dikkat et. Birleşik kelimeleri anlamsız parçalara bölme. Türkçe açıklamalar doğal ve kısa olsun. Yanıtı yalnızca istenen JSON şemasında üret.`;

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: JSON.stringify({ text, knownWords: Array.isArray(knownWords) ? knownWords.slice(0, 3000) : [] }) }
        ]
      })
    });
    if (!response.ok) {
      const detail = await response.text();
      console.error("OpenAI error", response.status, detail);
      throw new Error("AI sağlayıcısı isteği tamamlayamadı (" + response.status + ").");
    }
    const payload = await response.json();
    const parsed = JSON.parse(payload.choices?.[0]?.message?.content || "{}");
    return Response.json({ words: Array.isArray(parsed.words) ? parsed.words : [] }, { headers: cors });
  } catch (error) {
    console.error(error);
    return Response.json({ error: error instanceof Error ? error.message : "Beklenmeyen hata." }, { status: 500, headers: cors });
  }
});
