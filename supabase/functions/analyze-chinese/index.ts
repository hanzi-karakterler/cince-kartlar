import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const system = `Sen Mandarin Çincesi için kapsamlı bir sözlük çıkarma motorusun. Verilen kısa metin parçasındaki anlamlı Çince kelimeleri ve kalıpları mümkün olduğunca eksiksiz çıkar. Sabit kelime sayısı hedefi veya üst sınırı uygulama.
İsim, fiil, sıfat, zarf, zaman/yer ifadeleri, modal fiiller, anlamlı tek karakterli sözcükler (人、书、家、看、想、买、吃、去 gibi) ve öğretici kalıpları dahil et. 学习、重要、终于 gibi birleşik sözcükleri anlamsız parçalara ayırma. 的、了、着、过、吗、呢、吧、啊 gibi dilbilgisi parçacıklarını tek başına kart yapma. Aynı sözcüğü bir kez döndür. Metinde bulunmayan kelime ekleme. knownWords içindeki sözcükleri çıkar; daha uzun ve bağımsız bir kelimeyi yalnızca içinde bilinen karakter dizisi var diye eleme.
Her kelime için word (sadeleştirilmiş Çince), pinyin (ton işaretli), turkish (bağlama uygun kısa Türkçe), hsk (HSK 1-6, HSK 7-9, HSK dışı veya Belirsiz), context (kelimenin geçtiği orijinal tam cümle) alanlarını üret.
Bu parçadan öğretici cümleler de seç; chinese_sentence, pinyin, turkish alanlarını üret. Cümleleri metinden aynen al. knownSentences içindekileri tekrar etme.
Yalnızca JSON döndür: {"words":[{"word":"...","pinyin":"...","turkish":"...","hsk":"...","context":"..."}],"sentences":[{"chinese_sentence":"...","pinyin":"...","turkish":"..."}]}.`;
function splitIntoBatches(input: string): string[] {
 const sentences=input.match(/[^。！？!?；;\n]+[。！？!?；;]?|[^\n]+/g)?.map(s=>s.trim()).filter(Boolean)??[];
 const batches:string[]=[];let current:string[]=[];
 for(const sentence of sentences){current.push(sentence);if(current.length>=3){batches.push(current.join("\n"));current=[];}}
 if(current.length)batches.push(current.join("\n"));return batches.length?batches:[input];
}
async function analyzeBatch(apiKey:string,chunk:string,knownWords:string[],knownSentences:string[]){
 const response=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{"Authorization":`Bearer ${apiKey}`,"Content-Type":"application/json"},body:JSON.stringify({model:"gpt-4o-mini",temperature:0.1,max_tokens:3500,response_format:{type:"json_object"},messages:[{role:"system",content:system},{role:"user",content:JSON.stringify({text:chunk,knownWords,knownSentences})}]})});
 if(!response.ok){const detail=await response.text();console.error("OpenAI error",response.status,detail);throw new Error("AI sağlayıcısı isteği tamamlayamadı ("+response.status+").");}
 const payload=await response.json();return JSON.parse(payload.choices?.[0]?.message?.content||"{}");
}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return new Response("Method not allowed",{status:405,headers:cors});
 try{
  const {text,knownWords=[],knownSentences=[]}=await req.json();
  if(typeof text!=="string"||!text.trim())return Response.json({error:"Çince metin gerekli."},{status:400,headers:cors});
  if(text.length>12000)return Response.json({error:"Metin en fazla 12.000 karakter olabilir."},{status:400,headers:cors});
  const apiKey=Deno.env.get("OPENAI_API_KEY");if(!apiKey)throw new Error("OPENAI_API_KEY Supabase secret olarak ayarlanmamış.");
  const wordsKnown=Array.isArray(knownWords)?knownWords.slice(0,3000):[];
  const sentencesKnown=Array.isArray(knownSentences)?knownSentences.slice(0,1000):[];
  const batches=splitIntoBatches(text);const results:any[]=[];
  for(let i=0;i<batches.length;i+=3){const group=batches.slice(i,i+3);const groupResults=await Promise.all(group.map(chunk=>analyzeBatch(apiKey,chunk,wordsKnown,sentencesKnown)));results.push(...groupResults);}
  const seenWords=new Set(wordsKnown.map((w:string)=>w.trim()));const words:any[]=[];
  for(const result of results)for(const item of(Array.isArray(result.words)?result.words:[])){const key=typeof item.word==="string"?item.word.trim():"";if(!key||seenWords.has(key))continue;seenWords.add(key);words.push({...item,word:key});}
  const normalize=(s:string)=>s.trim().replace(/[。！？!?；;，,、\s]/g,"");
  const seenSentences=new Set(sentencesKnown.map((s:string)=>normalize(s)));const sentences:any[]=[];
  for(const result of results)for(const item of(Array.isArray(result.sentences)?result.sentences:[])){const key=typeof item.chinese_sentence==="string"?item.chinese_sentence.trim():"";const normalized=normalize(key);if(!key||seenSentences.has(normalized))continue;seenSentences.add(normalized);sentences.push({...item,chinese_sentence:key});}
  return Response.json({words,sentences:sentences.slice(0,8),batches:batches.length},{headers:cors});
 }catch(error){console.error(error);return Response.json({error:error instanceof Error?error.message:"Beklenmeyen hata."},{status:500,headers:cors});}
});