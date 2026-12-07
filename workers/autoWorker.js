// backend/workers/autoWorker.js
const { supabaseAdmin } = require('../config/supabase');
const { generateJSON, generateImages, PROMPTS } = require('../services/gemini');
const { findKeywords } = require('../services/dataforseo');

const ADMIN_ID = process.env.ADMIN_USER_ID;

// ─── Helper: Upload Image to Supabase Storage ───────────────
async function uploadImage(base64, folder) {
  try {
    const buffer = Buffer.from(base64, 'base64');
    const fileName = `${folder}/${Date.now()}-${Math.floor(Math.random() * 1000)}.png`;

    const { error } = await supabaseAdmin.storage
      .from('pinterest-images') // Make sure this bucket exists & is public
      .upload(fileName, buffer, { contentType: 'image/png' });

    if (error) throw error;

    const { data } = supabaseAdmin.storage.from('pinterest-images').getPublicUrl(fileName);
    return data.publicUrl;
  } catch (err) {
    console.error('[upload] failed:', err.message);
    return null;
  }
}

// ─── Main Auto Pilot Function ───────────────────────────────
async function runAutoPilot() {
  console.log('🚀 [AutoPilot] Started for Admin...');

  if (!ADMIN_ID) {
    return console.error('❌ ADMIN_USER_ID missing in .env');
  }

  // 1. Get Project
  const { data: project } = await supabaseAdmin
    .from('projects')
    .select('*')
    .eq('user_id', ADMIN_ID)
    .limit(1)
    .single();

  if (!project) {
    return console.error('❌ No project found for Admin. Please create one.');
  }

  console.log(`📂 Project: ${project.project_name} (${project.niche})`);

  // 2. Find Keywords (DataForSEO)
  console.log('🔍 Finding winnable keywords...');
  const kwData = await findKeywords({ seed: project.niche, country: project.country, limit: 20 });
  
  if (!kwData.keywords || kwData.keywords.length === 0) {
    return console.log('❌ No keywords found.');
  }

  // 3. AI Strategy (Pick best 3)
  console.log('🧠 AI selecting top 3 opportunities...');
  const aiStrategy = await generateJSON(
    PROMPTS.opportunity(project.niche, kwData.keywords.slice(0, 10)),
    'pro'
  );

  const opportunities = aiStrategy.opportunities || [];

  // 4. Process each opportunity
  for (const opp of opportunities) {
    console.log(`\n🎯 Processing: ${opp.keyword}`);

    // Save Opportunity
    await supabaseAdmin.from('opportunities').insert({
      user_id: ADMIN_ID,
      project_id: project.id,
      keyword: opp.keyword,
      why_winnable: opp.why_winnable,
      suggested_angle: opp.suggested_angle,
      status: 'approved' // Auto-approve
    });

    // Generate Article
    console.log(`  ✍️ Writing article...`);
    const articleData = await generateJSON(
      PROMPTS.writeArticle(opp.keyword, opp.keyword),
      'pro'
    );

    // Generate Article Images
    console.log(`  🖼️ Generating article images...`);
    const rawImages = await generateImages(articleData.imagePrompts || []);
    const imageUrls = [];
    for (const b64 of rawImages) {
      const url = await uploadImage(b64, 'articles');
      if (url) imageUrls.push(url);
    }

    // Save Article
    const { data: savedArticle } = await supabaseAdmin.from('articles').insert({
      user_id: ADMIN_ID,
      project_id: project.id,
      title: opp.keyword,
      content: articleData.content,
      meta_title: articleData.metaTitle,
      meta_description: articleData.metaDescription,
      schema_markup: { faq: articleData.faq },
      images: imageUrls,
      geo_score: 95,
      workflow_status: 'approved'
    }).select().single();

    console.log(`  ✅ Article saved! (ID: ${savedArticle?.id})`);

    // Generate Pinterest Kit
    console.log(`  📌 Creating Pinterest Kit...`);
    const pinData = await generateJSON(
      PROMPTS.pinterestKit(opp.keyword),
      'pro'
    );

    // Generate Pinterest Images
    console.log(`  🎨 Generating pins...`);
    const rawPins = await generateImages(pinData.imagePrompts || []);
    const pinUrls = [];
    for (const b64 of rawPins) {
      const url = await uploadImage(b64, 'pins');
      if (url) pinUrls.push(url);
    }

    // Save Pinterest Kit
    await supabaseAdmin.from('pinterest_kits').insert({
      user_id: ADMIN_ID,
      project_id: project.id,
      article_id: savedArticle?.id,
      article_title: opp.keyword,
      pin_titles: pinData.pinTitles,
      description: pinData.description,
      boards: pinData.boards,
      image_urls: pinUrls,
      status: 'ready'
    });

    console.log(`  ✅ Pinterest Kit saved!`);
  }

  // Notification
  await supabaseAdmin.from('notifications').insert({
    user_id: ADMIN_ID,
    type: 'milestone',
    title: 'Auto Pilot Finished',
    message: `Generated ${opportunities.length} articles and Pinterest kits.`,
  });

  console.log('\n🏁 [AutoPilot] Finished successfully.');
}

module.exports = { runAutoPilot };
