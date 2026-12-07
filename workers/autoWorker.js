const { supabaseAdmin } = require('../config/supabase');
const { generateJSON, generateImages, PROMPTS } = require('../services/gemini');
const { findKeywords } = require('../services/dataforseo');

const ADMIN_ID = process.env.ADMIN_USER_ID;

async function uploadImage(base64, folder) {
  try {
    const buffer = Buffer.from(base64, 'base64');
    const fileName = `${folder}/${Date.now()}-${Math.floor(Math.random() * 1000)}.png`;
    const { error } = await supabaseAdmin.storage.from('pinterest-images').upload(fileName, buffer, { contentType: 'image/png' });
    if (error) throw error;
    return supabaseAdmin.storage.from('pinterest-images').getPublicUrl(fileName).data.publicUrl;
  } catch (err) {
    console.error('[upload] failed:', err.message);
    return null;
  }
}

// 🚀 Yahan humne "customTopic" aur "customNiche" accept karna shuru kiya hai
async function runAutoPilot(customNiche = null, customTopic = null) {
  console.log('🚀 [AutoPilot] Started...');

  let project = { niche: customNiche || 'tech', country: 'us', id: '22222222-2222-2222-2222-222222222222' };
  
  if (!customNiche && !customTopic) {
    // Agar manually kuch nahi diya, toh database se project uthao
    const { data: projects } = await supabaseAdmin.from('projects').select('*').eq('user_id', ADMIN_ID).limit(1);
    if (!projects || projects.length === 0) return console.error('❌ No project found. Please create one or pass a topic.');
    project = projects[0];
  }

  console.log(`📂 Niche: ${project.niche} | Target Topic: ${customTopic || 'Auto-Detect'}`);

  try {
    let topicsToProcess = [];

    // AGAR USER NE TOPIC DIYA HAI (Manual Mode)
    if (customTopic) {
      console.log(`🎯 Manual Mode: Processing exactly "${customTopic}"`);
      topicsToProcess = [
        { keyword: customTopic, why_winnable: 'Manually selected by Admin', suggested_angle: 'Comprehensive Guide', ranking_probability: 'High' }
      ];
    } 
    // WARNA AI AUTOMATIC CHALEGA (Auto Mode)
    else {
      console.log('🔍 Auto Mode: Finding winnable keywords...');
      let kwData = { keywords: [] };
      try {
        kwData = await findKeywords({ seed: project.niche, country: project.country || 'us', limit: 20 });
      } catch (e) {
        console.log('⚠️ DataForSEO Failed. Using Mock keywords.');
        kwData.keywords = [{ keyword: `best ${project.niche} tools 2026`, volume: 1000, difficulty: 15 }];
      }

      console.log('🧠 AI selecting top 3 opportunities...');
      const aiStrategy = await generateJSON(PROMPTS.opportunity(project.niche, kwData.keywords || []), 'pro');
      topicsToProcess = aiStrategy.opportunities || [];
    }

    // PROCESS EACH TOPIC
    for (const opp of topicsToProcess) {
      console.log(`\n=========================================`);
      console.log(`🎯 Processing: ${opp.keyword}`);

      await supabaseAdmin.from('opportunities').insert({
        user_id: ADMIN_ID, project_id: project.id, keyword: opp.keyword,
        why_winnable: opp.why_winnable, suggested_angle: opp.suggested_angle, status: 'approved'
      });

      console.log(`  ✍️ Writing article...`);
      const articleData = await generateJSON(PROMPTS.writeArticle(opp.keyword, opp.keyword), 'pro');

      console.log(`  🖼️ Generating images...`);
      const rawImages = await generateImages(articleData.imagePrompts || []);
      const imageUrls = [];
      for (const b64 of rawImages) { const url = await uploadImage(b64, 'articles'); if (url) imageUrls.push(url); }

      const { data: savedArticle } = await supabaseAdmin.from('articles').insert({
        user_id: ADMIN_ID, project_id: project.id, title: opp.keyword,
        content: articleData.content, meta_title: articleData.metaTitle, meta_description: articleData.metaDescription,
        schema_markup: { faq: articleData.faq }, images: imageUrls, geo_score: 95, workflow_status: 'approved'
      }).select().single();

      console.log(`  📌 Creating Pinterest Kit...`);
      const pinData = await generateJSON(PROMPTS.pinterestKit(opp.keyword), 'pro');
      const rawPins = await generateImages(pinData.imagePrompts || []);
      const pinUrls = [];
      for (const b64 of rawPins) { const url = await uploadImage(b64, 'pins'); if (url) pinUrls.push(url); }

      await supabaseAdmin.from('pinterest_kits').insert({
        user_id: ADMIN_ID, project_id: project.id, article_id: savedArticle?.id,
        article_title: opp.keyword, pin_titles: pinData.pinTitles, description: pinData.description,
        boards: pinData.boards, image_urls: pinUrls, status: 'ready'
      });
      console.log(`  ✅ Done!`);
    }
    console.log('\n🏁 [AutoPilot] Finished successfully.');
  } catch (err) {
    console.error('❌ [AutoPilot] Fatal Error:', err.message);
  }
}

module.exports = { runAutoPilot };
