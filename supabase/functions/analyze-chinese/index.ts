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
    const { text, knownWords = [], knownSentences = [] } = await req.json();
    if (typeof text !== "string" || !text.trim()) {
      return Response.json({ error: "Çince metin gerekli." }, { status: 400, headers: cors });
    }
    if (text.length > 12000) {
      return Response.json({ error: "Metin en fazla 12.000 karakter olabilir." }, { status: 400, headers: cors });
    }

    const apiKey = Deno.env.get("OPENAI_API_KEY");
    if (!apiKey) throw new Error("OPENAI_API_KEY Supabase secret olarak ayarlanmamış.");

    const system = `Sen Mandarin Çincesi için kapsamlı ve titiz çalışan bir sözlük çıkarma motorusun. Görevin metindeki yeni ve öğretmeye değer kelime/ifadeleri seçmek değil, mümkün olduğunca EKSİKSİZ biçimde ayıklamaktır. Kısa bir metinde bile yalnızca birkaç örnekle yetinme. Metni baştan sona tara ve her cümleyi ayrı ayrı incele.

KELİME AYIKLAMA KURALLARI:
1. Metinde gerçekten bulunan tüm anlamlı sözcükleri ve kalıplaşmış ifadeleri çıkar. İsimler, fiiller, sıfatlar, zarflar, ölçü/sayı ifadeleri, zaman/yer ifadeleri, bağlaç niteliğindeki anlamlı sözcükler, modal fiiller, yardımcı fiiller, deyimler ve sık kullanılan sözcük öbekleri dahil olsun.
2. Çok karakterli sözcükleri doğru sözlük birimleri halinde koru. Örneğin 学习, 重要, 终于 gibi sözcükleri gereksiz yere karakterlerine ayırma. Metinde bağımsız anlam taşıyan tek karakterli sözcükler varsa (ör. 人、书、家、看、想、买、吃、去), onları da dahil et.
3. 的、了、着、过、吗、呢、吧、啊 gibi dilbilgisi parçacıklarını ve tek başına kart değeri olmayan işlevsel parçaları çıkarma. Ancak anlam taşıyan tek karakterli sözcükleri sırf tek karakter oldukları için eleme.
4. Aynı sözcük metinde birçok kez geçse de yalnızca bir kez döndür. Aynı sözcüğün farklı çekim/bağlam kullanımlarını ayrı kart yapma; bağlam için en açıklayıcı cümleyi seç.
5. Metinde bulunan öğretici çok sözcüklü kalıpları da dahil et; fakat aynı karakter dizisini hem gereksiz alt parçalara bölerek hem de bütün olarak tekrar tekrar verme. Sözcük ile kalıp arasında gerçek bir anlam/öğrenme farkı varsa ikisini de ekleyebilirsin.
6. Kişi ve yer adlarını yalnızca öğrenmeye değer ve metinde önemliyse ekle. Metinde bulunmayan hiçbir sözcüğü tahmin ederek ekleme.
7. knownWords listesindeki kelimeleri kesinlikle döndürme. Bu liste kullanıcının daha önce kaydettiği kelimelerdir; farklı cümlede geçseler bile tekrar önerme. Karakter dizisi eşleşmesini tam sözcük düzeyinde değerlendir; bilinen bir kelimenin içinde geçen daha uzun, bağımsız bir kelimeyi otomatik eleme.
8. Son kontrol: Metindeki her cümleyi yeniden tara ve ilk geçişte atlanmış anlamlı kelime olup olmadığını kontrol et. Çıktıyı gereksiz yere kısa tutma; sabit kelime sayısı hedefi veya üst sınırı uygulama.

Her kelime için:
- word: sadeleştirilmiş Çince yazım
- pinyin: doğru ton işaretli Hanyu Pinyin
- turkish: bağlama uygun, kısa ve açıklayıcı Türkçe anlam
- hsk: HSK 1, HSK 2, HSK 3, HSK 4, HSK 5, HSK 6, HSK 7-9 veya "HSK dışı". Emin değilsen "Belirsiz" yaz.
- context: kelimenin geçtiği orijinal tam cümle; metinden aynen al.

Ayrıca metinden 3-8 adet öğretici cümle seç (metin kısa ise daha az). Her cümle için chinese_sentence, pinyin (ton işaretli), turkish alanlarını üret. Cümleleri metinden aynen al; anlamı değiştirme. knownSentences listesindeki cümleleri tekrar önerme; yalnızca noktalama farkı olan tekrarları da ele. Kelime listesinde context alanlarını kaynak cümle olarak koru.

Yalnızca geçerli JSON döndür. Şema: {"words":[{"word":"...","pinyin":"...","turkish":"...","hsk":"...","context":"..."}],"sentences":[{"chinese_sentence":"...","pinyin":"...","turkish":"..."}]}.`;

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.1,
        max_tokens: 6000,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: JSON.stringify({ text, knownWords: Array.isArray(knownWords) ? knownWords.slice(0, 3000) : [], knownSentences: Array.isArray(knownSentences) ? knownSentences.slice(0, 1000) : [] }) }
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
    return Response.json({ words: Array.isArray(parsed.words) ? parsed.words : [], sentences: Array.isArray(parsed.sentences) ? parsed.sentences : [] }, { headers: cors });
  } catch (error) {
    console.error(error);
    return Response.json({ error: error instanceof Error ? error.message : "Beklenmeyen hata." }, { status: 500, headers: cors });
  }
});
