import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const system = `Mandarin Çince metin analizcisisin. Verilen metin parçasında açıkça bulunan anlamlı Çince kelime ve kalıpları mümkün olduğunca eksiksiz çıkar; her parçada en fazla 8 anlamlı kelime veya kalıp çıkar; metindeki önemli ve öğretici ifadeleri atlama. Tek başına duran tek Çince karakterleri veya harfleri kelime diye çıkarma; yalnızca en az iki Hanzi karakterinden oluşan gerçek kelime ve kalıpları seç. Tekrar, parçacık (的、了、吗 vb.) veya anlamsız alt parça ekleme. knownWords içindekileri çıkar. Her kelimede word, ton işaretli pinyin, kısa Türkçe turkish, hsk ve metinden kısa context ver. Metinden en fazla 1 öğretici cümle seç; yoksa sentences boş dizi olsun. Sadece geçerli JSON döndür: {"words":[{"word":"...","pinyin":"...","turkish":"...","hsk":"...","context":"..."}],"sentences":[{"chinese_sentence":"...","pinyin":"...","turkish":"..."}]}.`;
const reviewSystem = `İkinci tur Mandarin Çince sözlük denetçisisin. Orijinal metni baştan sona yeniden tara. İlk turda çıkarılmış kelimeler dışında unutulmuş, metinde gerçekten bulunan anlamlı sözcükleri, fiilleri, isimleri, sıfatları, zarfları ve öğretici kalıpları bul. Tek başına duran tek Çince karakterleri veya harfleri kelime olarak ekleme; yalnızca en az iki Hanzi karakterinden oluşan gerçek kelimeleri ve kalıpları seç. Yalnızca EKSİK olanları döndür. İlk listede veya knownWords içinde olanları tekrar etme. Dilbilgisi parçacıklarını, anlamsız alt parçaları ve metinde bulunmayan kelimeleri ekleme. Her kelime için word, pinyin (ton işaretli), turkish, hsk, context (orijinal tam cümle) alanlarını ver. Cümle üretme. JSON: {"words":[{"word":"...","pinyin":"...","turkish":"...","hsk":"...","context":"..."}]}.`;
function splitIntoBatches(input:string):string[]{
 const batches:string[]=[];
 const units=input.split(/(?<=[。！？!?；;\n])/u).map(s=>s.trim()).filter(Boolean);
 for(const unit of units){
  for(let i=0;i<unit.length;i+=200){
   batches.push(unit.slice(i,i+200));
  }
 }
 return batches.length?batches:[input.slice(0,200)];
}
async function askAI(apiKey:string,systemPrompt:string,userData:unknown,maxTokens:number,temperature=0.1){
 const response=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{"Authorization":`Bearer ${apiKey}`,"Content-Type":"application/json"},body:JSON.stringify({model:"gpt-4o-mini",temperature,max_tokens:maxTokens,response_format:{type:"json_object"},messages:[{role:"system",content:systemPrompt},{role:"user",content:JSON.stringify(userData)}]})});
 if(!response.ok){const detail=await response.text();console.error("OpenAI error",response.status,detail);throw new Error("AI sağlayıcısı isteği tamamlayamadı ("+response.status+").");}
 const payload=await response.json();
 const content=payload.choices?.[0]?.message?.content||"";
 try{return JSON.parse(content||"{}");}
 catch(error){console.error("OpenAI JSON parse failed",payload.choices?.[0]?.finish_reason,content.length);throw new Error("Bir metin parçasının analizi tamamlanamadı. Daha küçük parçalarla yeniden deneyin.");}
}
async function analyzeAndReview(apiKey:string,chunk:string,knownWords:string[],knownSentences:string[]){
 // First pass extracts the main vocabulary and one useful sentence.
 const first=await askAI(apiKey,system,{text:chunk,knownWords,knownSentences},3000);
 const firstWords=Array.isArray(first.words)?first.words:[];
 const firstSentences=Array.isArray(first.sentences)?first.sentences:[];
 // Second pass independently checks the same source chunk for meaningful omissions.
 let reviewWords:any[]=[];
 // The review pass is an enhancement, not a blocker. If it fails, keep the first-pass result.
 try{
  const review=await askAI(
   apiKey,
   reviewSystem,
   {text:chunk,firstPassWords:firstWords,knownWords},
   2200
  );
  reviewWords=Array.isArray(review.words)?review.words:[];
 }catch(error){
  console.error("Second-pass review failed; keeping first-pass words:",error);
 }
 const combined=[...firstWords,...reviewWords];
 const seen=new Set<string>();
 // Strict grounding: only accept vocabulary whose exact Hanzi appears in this submitted chunk.
 // This prevents unrelated words from older decks or model guesses from becoming card candidates.
 const words=combined.filter((item:any)=>{
  const key=typeof item.word==="string"?item.word.trim():"";
  const hanziCount=(key.match(/[\\u3400-\\u9fff]/gu)||[]).length;
  if(!key||hanziCount<2||!/[\\u3400-\\u9fff]/u.test(key)||!chunk.includes(key)||seen.has(key))return false;
  seen.add(key);return true;
 });
 const sentences=firstSentences.filter((item:any)=>{
  const sentence=typeof item.chinese_sentence==="string"?item.chinese_sentence.trim():"";
  return sentence.length>0&&chunk.includes(sentence);
 });
 return {words,sentences};
}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return new Response("Method not allowed",{status:405,headers:cors});
 try{
  const {text="",knownWords=[],knownSentences=[],mode="vocab",level="HSK 4",count=10,variation=0}=await req.json();
  const apiKey=Deno.env.get("OPENAI_API_KEY");if(!apiKey)throw new Error("OPENAI_API_KEY Supabase secret olarak ayarlanmamış.");
  if(mode==="quiz"){
    const safeLevel=["HSK 3","HSK 4","HSK 5","HSK 6"].includes(level)?level:"HSK 4";
    const safeCount=Math.max(5,Math.min(15,Number(count)||10));
    const result=await askAI(apiKey,
      `Sen deneyimli bir Mandarin Çince sınav hazırlayıcısısın. Öğrenciye ${safeLevel} seviyesinde, gerçek bir deneme sınavı hazırla. Öğrenci herhangi bir metin sağlamadı: önce bu seviyeye uygun, özgün ve doğal bir Çince okuma parçası oluştur. Ardından tam ${safeCount} çoktan seçmeli soru üret. Soruların dağılımı dengeli olsun: okuduğunu anlama, kelime bilgisi, kelimeyi bağlamda anlama, dilbilgisi ve uygun cümle/ifadeyi seçme. Okuma parçasına dayalı sorular mutlaka passage içeriğiyle cevaplanabilsin; diğer sorular aynı HSK seviyesinde bağımsız olabilir. HSK 3 kısa ve temel, HSK 4 orta, HSK 5 daha karmaşık, HSK 6 ileri düzey olsun. Her soruda tam 4 seçenek ver; yalnızca bir doğru cevap olsun; answer_index 0-3 arasında sıfır tabanlı indeks olsun. Her soru için kısa Türkçe açıklama ver. Soru kökleri Türkçe, Çince veya ikisinin karışımı olabilir; Çince hedef ifadeleri mutlaka Hanzi ile yaz. Aynı soruyu tekrar etme. JSON biçimi: {"passage":"...","questions":[{"question":"...","options":["...","...","...","..."],"answer_index":0,"explanation":"..."}]}. Tam olarak istenen soru sayısını üret.`,
      {level:safeLevel,count:safeCount},6000);
    const questions=Array.isArray(result.questions)?result.questions.slice(0,safeCount):[];
    if(questions.length!==safeCount)throw new Error("Sınav tamamlanamadı. Yeniden oluşturmayı dene.");
    return Response.json({passage:typeof result.passage==="string"?result.passage:"",questions},{headers:cors});
  }
  if(mode==="word-list"){
    const list=text.split(/[\\r\\n]+/).map((w:string)=>w.trim()).filter(Boolean);
    if(!list.length)return Response.json({words:[]},{headers:cors});
    if(list.length>300)return Response.json({error:"Tek seferde en fazla 300 kelime aktarabilirsiniz."},{status:400,headers:cors});
    const wordPrompt=`Sen Mandarin Çince sözlük asistanısın. Sana Çince kelime ve kalıpları verilecek. Her satırı ayrı işle ve aynı ifadeyi word alanında aynen koru. Pinyin alanına doğru ton işaretli Mandarin pinyinini, turkish alanına kısa ve doğru Türkçe anlamını, hsk alanına uygun HSK seviyesini yaz. Yeni kelime ekleme, satırları birleştirme veya atlama. Her girdi için bir sonuç üret. JSON: {"words":[{"word":"...","pinyin":"...","turkish":"...","hsk":"HSK 4"}]}.`;
    const chunks:string[][]=[];
    for(let i=0;i<list.length;i+=10)chunks.push(list.slice(i,i+10));
    const results:any[]=[];
    for(let i=0;i<chunks.length;i+=4){
      const group=chunks.slice(i,i+4);
      const completed=await Promise.all(group.map(batch=>askAI(apiKey,wordPrompt,{words:batch},1800)));
      results.push(...completed);
    }
    const words=results.flatMap((item:any)=>Array.isArray(item.words)?item.words:[]);
    return Response.json({words},{headers:cors});
  }
  if(mode==="practice-sentences"){
    const learnedWords=Array.isArray(knownWords)?knownWords.slice(0,250):[];
    const referenceSentences=Array.isArray(knownSentences)?knownSentences.slice(-100):[];
    if(learnedWords.length<3)return Response.json({sentences:[],message:"En az 3 öğrenilmiş kelime gerekli."},{headers:cors});
    const variationSeed=Number(variation)||0;
    const normalizeSentence=(s:string)=>s.trim().replace(/[。！？!?；;，,、\\s]/g,"");
    const previous=new Set(referenceSentences.filter((s:string)=>typeof s==="string").map((s:string)=>normalizeSentence(s)));
    const themes=["günlük alışveriş ve para","arkadaşlarla plan yapmak","seyahat ve ulaşım","ev işleri ve aile","üniversite ve dersler","restoranda yemek siparişi","hava durumu ve hafta sonu","iş ve günlük rutin","sağlık ve spor","beklenmedik küçük bir olay","birine rica etmek","geçmişte yaşanan bir deneyim"];
    const theme=themes[variationSeed%themes.length];
    const prompt=`Sen Mandarin Çince öğretmenisin. Tema: ${theme}. Birbirinden farklı 5 adet doğal Mandarin cümlesi üret. Her cümlede öğrencinin öğrendiği kelimelerden en az 2 tanesini doğal biçimde kullan. Önceki cümleleri asla tekrar etme: ${JSON.stringify(referenceSentences)}. Öncekilerden farklı konu, dilbilgisi yapısı, iletişim amacı ve kelime sırası kullan. Aynı başlangıç kalıbını tekrarlama. HSK 3-4 düzeyinde, kısa-orta uzunlukta cümleler kur. Gereksiz yeni kelime ekleme. Her cümle için ton işaretli pinyin ve doğal Türkçe çeviri ver. JSON: {"sentences":[{"chinese_sentence":"...","pinyin":"...","turkish":"..."}]}.`;
    const result=await askAI(apiKey,prompt,{learnedWords,referenceSentences,variation:variationSeed,theme},5000,0.95);
    const fresh=(Array.isArray(result.sentences)?result.sentences:[]).filter((x:any)=>typeof x.chinese_sentence==="string"&&!previous.has(normalizeSentence(x.chinese_sentence)));
    return Response.json({sentences:fresh.slice(0,1)},{headers:cors});
  }
  if(typeof text!=="string"||!text.trim())return Response.json({error:"Çince metin gerekli."},{status:400,headers:cors});
  if(text.length>12000)return Response.json({error:"Metin en fazla 12.000 karakter olabilir."},{status:400,headers:cors});
  if(mode==="grammar"){
    const result=await askAI(apiKey,`Sen Mandarin Çincesi dilbilgisi öğretmenisin. Türkçe açıkla. Metindeki önemli gramer yapılarını (ör. 把、被、了、过、着、虽然…但是、因为…所以、即使…也), cümle yapısını ve bağlaçları belirle. Her yapı için metinden orijinal örnek, pinyin, Türkçe anlam ve seviyeye uygun açıklama ver. Metinde bulunmayan yapıyı varmış gibi gösterme. JSON döndür: {"grammar":[{"pattern":"...","explanation_tr":"...","example":"...","pinyin":"...","translation":"..."}],"sentence_analysis":[{"sentence":"...","structure_tr":"..."}]}`,{text},3500);
   return Response.json({result},{headers:cors});
  }
  const wordsKnown=Array.isArray(knownWords)?knownWords.slice(0,3000):[];
  const sentencesKnown=Array.isArray(knownSentences)?knownSentences.slice(0,1000):[];
  const batches=splitIntoBatches(text);const results:any[]=[];
  // Process up to three small batches concurrently to reduce total analysis time.
  // Keep concurrency bounded to avoid rate limits and oversized Edge Function workloads.
  for(let i=0;i<batches.length;i+=3){
   const group=batches.slice(i,i+3);
   const completed=await Promise.all(group.map(chunk=>analyzeAndReview(apiKey,chunk,wordsKnown,sentencesKnown)));
   results.push(...completed);
  }
  const seenWords=new Set(wordsKnown.map((w:string)=>w.trim()));const words:any[]=[];
  for(const result of results)for(const item of(Array.isArray(result.words)?result.words:[])){
   const key=typeof item.word==="string"?item.word.trim():"";if(!key||seenWords.has(key))continue;
   seenWords.add(key);words.push({...item,word:key});
  }
  const normalize=(s:string)=>s.trim().replace(/[。！？!?；;，,、\s]/g,"");
  const seenSentences=new Set(sentencesKnown.map((s:string)=>normalize(s)));const sentences:any[]=[];
  for(const result of results)for(const item of(Array.isArray(result.sentences)?result.sentences:[])){
   const key=typeof item.chinese_sentence==="string"?item.chinese_sentence.trim():"";const normalized=normalize(key);
   if(!key||seenSentences.has(normalized))continue;seenSentences.add(normalized);sentences.push({...item,chinese_sentence:key});
  }
  return Response.json({words,sentences:sentences.slice(0,8),batches:batches.length,reviewPass:true},{headers:cors});
 }catch(error){console.error(error);return Response.json({error:error instanceof Error?error.message:"Beklenmeyen hata."},{status:500,headers:cors});}
});