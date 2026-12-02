(() => {
  const cfg = window.NILLOC_CONFIG || {};
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  let sb, currentUser, currentProfile, currentPatient, currentScreening;
  let patientCache = [], screeningCache = [];
  const fmtDate = (v) => v ? new Date(v).toLocaleString() : "—";
  const val = (v) => v === null || v === undefined || v === "" ? "—" : v;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function toast(message, error=false) {
    const el=$("#toast"); el.textContent=message; el.style.background=error?"#8f2635":"#0B1F33"; el.classList.add("show");
    setTimeout(()=>el.classList.remove("show"),3200);
  }
  function showPage(name) {
    $$(".page").forEach(p=>p.classList.add("hidden"));
    const target=$("#page-"+name); if(target) target.classList.remove("hidden");
    const labels={dashboard:"Dashboard",patients:"Patients", "new-patient":"Register patient","patient-profile":"Patient profile","new-screening":"New screening",screenings:"Screening records","screening-details":"Screening report",staff:"Staff & access"};
    $("#page-title").textContent=labels[name]||"NILLOC";
    $$(".nav-link[data-page]").forEach(b=>b.classList.toggle("active",b.dataset.page===name));
    $("#sidebar").classList.remove("open");
    if(name==="dashboard") loadDashboard();
    if(name==="patients") loadPatients();
    if(name==="screenings") loadScreenings();
    if(name==="new-screening") prepareScreeningForm();
    if(name==="staff") loadStaff();
  }
  function go(name){showPage(name)}
  async function requireData(promise) {
    const {data,error}=await promise; if(error) throw error; return data;
  }
  async function init() {
    if(!cfg.SUPABASE_URL || cfg.SUPABASE_URL.startsWith("YOUR_") || !cfg.SUPABASE_ANON_KEY || cfg.SUPABASE_ANON_KEY.startsWith("YOUR_")) {
      toast("Add your Supabase URL and anon key in js/config.js",true); return;
    }
    sb=window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY);
    const {data:{session}}=await sb.auth.getSession();
    if(session) await enterApp(session.user); else showLogin();
    sb.auth.onAuthStateChange((_event,session)=>{ if(session) enterApp(session.user); else showLogin(); });
  }
  function showLogin(){ $("#login-view").classList.remove("hidden"); $("#app-view").classList.add("hidden"); }
  async function enterApp(user) {
    currentUser=user;
    try {
      currentProfile=await requireData(sb.from("profiles").select("*").eq("id",user.id).single());
      $("#login-view").classList.add("hidden"); $("#app-view").classList.remove("hidden");
      $("#user-name").textContent=currentProfile.full_name||user.email;
      $("#user-role").textContent=currentProfile.role;
      $("#user-avatar").textContent=(currentProfile.full_name||user.email||"N").charAt(0).toUpperCase();
      $$(".admin-only").forEach(x=>x.classList.toggle("hidden",currentProfile.role!=="admin"));
      $("#today-label").textContent=new Date().toLocaleDateString(undefined,{weekday:"short",day:"numeric",month:"short",year:"numeric"});
      go("dashboard");
    } catch(e) { toast("Could not load staff profile: "+e.message,true); await sb.auth.signOut(); }
  }
  $("#login-form").addEventListener("submit",async e=>{
    e.preventDefault(); const btn=e.submitter; btn.disabled=true; btn.textContent="Signing in…";
    const {error}=await sb.auth.signInWithPassword({email:$("#login-email").value.trim(),password:$("#login-password").value});
    btn.disabled=false;btn.textContent="Sign in"; if(error)toast(error.message,true);
  });
  $("#logout-btn").addEventListener("click",()=>sb.auth.signOut());
  $("#menu-toggle").addEventListener("click",()=>$("#sidebar").classList.toggle("open"));
  $$(".nav-link[data-page]").forEach(b=>b.addEventListener("click",()=>go(b.dataset.page)));
  $$("[data-go]").forEach(b=>b.addEventListener("click",()=>go(b.dataset.go)));
  $$("[data-go]").forEach(b=>b.addEventListener("click",()=>{}));
  $("#top-new-screening").addEventListener("click",()=>go("new-screening"));
  $("#add-patient-btn").addEventListener("click",()=>go("new-patient"));
  $("#patient-form").addEventListener("submit",savePatient);
  $("#screening-form").addEventListener("submit",saveScreening);
  $("#patient-search").addEventListener("input",renderPatients);
  $("#screening-search").addEventListener("input",renderScreenings);
  $("#status-filter").addEventListener("change",renderScreenings);
  $("#profile-new-screening").addEventListener("click",()=>go("new-screening"));
  $("#download-pdf").addEventListener("click",downloadReport);

  async function loadDashboard(){
    try {
      const [patients, screenings]=await Promise.all([
        requireData(sb.from("patients").select("id",{count:"exact",head:true})),
        requireData(sb.from("screenings").select("id,bp_classification,authorization_status,screening_date,final_systolic,final_diastolic,patient:patients(id,patient_number,surname,other_names)").order("screening_date",{ascending:false}).limit(8))
      ]);
      const [pCount,sCount,high,pending]=await Promise.all([
        sb.from("patients").select("*",{count:"exact",head:true}),
        sb.from("screenings").select("*",{count:"exact",head:true}),
        sb.from("screenings").select("*",{count:"exact",head:true}).ilike("bp_classification","%high%"),
        sb.from("screenings").select("*",{count:"exact",head:true}).eq("authorization_status","pending")
      ]);
      [pCount,sCount,high,pending].forEach(x=>{if(x.error)throw x.error});
      $("#stat-patients").textContent=pCount.count??0; $("#stat-screenings").textContent=sCount.count??0;
      $("#stat-highbp").textContent=high.count??0; $("#stat-pending").textContent=pending.count??0;
      $("#recent-table").innerHTML=screenings.length?screenings.map(s=>`<tr><td><strong>${esc((s.patient?.surname||"")+" "+(s.patient?.other_names||""))}</strong><br><small>${esc(s.patient?.patient_number||"")}</small></td><td>${esc(new Date(s.screening_date).toLocaleDateString())}</td><td>${val(s.final_systolic)}/${val(s.final_diastolic)} mmHg</td><td>${status(s.authorization_status)}</td><td><button class="table-action" data-screen="${s.id}">Open</button></td></tr>`).join(""):`<tr><td colspan="5" class="empty">No screening records yet.</td></tr>`;
      bindScreenButtons();
    } catch(e){toast("Dashboard could not load: "+e.message,true)}
  }
  function status(s){return `<span class="status ${s==="approved"?"approved":"pending"}">${esc(s||"pending")}</span>`}
  async function loadPatients(){
    try { patientCache=await requireData(sb.from("patients").select("*").order("created_at",{ascending:false}).limit(1000)); renderPatients(); }
    catch(e){toast("Could not load patients: "+e.message,true)}
  }
  function renderPatients(){
    const q=($("#patient-search").value||"").toLowerCase();
    const rows=patientCache.filter(p=>[p.patient_number,p.surname,p.other_names,p.email,p.whatsapp_number].join(" ").toLowerCase().includes(q));
    $("#patient-count").textContent=`${rows.length} patients`;
    $("#patients-table").innerHTML=rows.length?rows.map(p=>`<tr><td><strong>${esc(p.patient_number)}</strong></td><td>${esc(p.surname+" "+(p.other_names||""))}</td><td>${val(p.age)} / ${val(p.gender)}</td><td>${esc(p.whatsapp_number||p.email||"—")}</td><td>${new Date(p.created_at).toLocaleDateString()}</td><td><button class="table-action" data-patient="${p.id}">View profile</button></td></tr>`).join(""):`<tr><td colspan="6" class="empty">No matching patients.</td></tr>`;
    $$("[data-patient]").forEach(b=>b.addEventListener("click",()=>openPatient(b.dataset.patient)));
  }
  async function savePatient(e){
    e.preventDefault(); const f=e.currentTarget, d=Object.fromEntries(new FormData(f).entries());
    const btn=f.querySelector('[type="submit"]');btn.disabled=true;
    try{
      const patient_number="NMC-"+new Date().getFullYear()+"-"+crypto.randomUUID().slice(0,8).toUpperCase();
      const payload={patient_number,surname:d.surname.trim(),other_names:d.other_names||null,age:d.age?Number(d.age):null,gender:d.gender||null,email:d.email||null,whatsapp_number:d.whatsapp_number||null,email_consent:f.email_consent.checked,whatsapp_consent:f.whatsapp_consent.checked,consent_recorded_at:(f.email_consent.checked||f.whatsapp_consent.checked)?new Date().toISOString():null,created_by:currentUser.id};
      const row=await requireData(sb.from("patients").insert(payload).select().single());
      toast("Patient registered successfully.");f.reset();await openPatient(row.id);
    }catch(err){toast("Could not save patient: "+err.message,true)}finally{btn.disabled=false}
  }
  async function openPatient(id){
    try{
      currentPatient=await requireData(sb.from("patients").select("*").eq("id",id).single());
      const screens=await requireData(sb.from("screenings").select("*").eq("patient_id",id).order("screening_date",{ascending:false}));
      $("#profile-heading").textContent=currentPatient.surname+" "+(currentPatient.other_names||"");
      $("#profile-subtitle").textContent=currentPatient.patient_number;
      const cards=[["Patient number",currentPatient.patient_number],["Age / gender",`${val(currentPatient.age)} / ${val(currentPatient.gender)}`],["Email",currentPatient.email],["WhatsApp",currentPatient.whatsapp_number],["Email report consent",currentPatient.email_consent?"Yes":"No"],["WhatsApp report consent",currentPatient.whatsapp_consent?"Yes":"No"]];
      $("#profile-details").innerHTML=cards.map(c=>`<div class="detail-card"><small>${esc(c[0])}</small><strong>${esc(c[1]??"—")}</strong></div>`).join("");
      $("#profile-screenings").innerHTML=screens.length?screens.map(s=>`<tr><td>${fmtDate(s.screening_date)}</td><td>${val(s.final_systolic)}/${val(s.final_diastolic)} mmHg</td><td>FBS ${val(s.fbs_result)} · RBS ${val(s.rbs_result_1)}</td><td>${status(s.authorization_status)}</td><td><button class="table-action" data-screen="${s.id}">Open</button></td></tr>`).join(""):`<tr><td colspan="5" class="empty">No screenings recorded for this patient.</td></tr>`;
      go("patient-profile");bindScreenButtons();
    }catch(e){toast("Could not open patient: "+e.message,true)}
  }
  async function prepareScreeningForm(){
    try{
      const patients=await requireData(sb.from("patients").select("id,patient_number,surname,other_names").order("surname").limit(1000));
      $("#screen-patient").innerHTML='<option value="">Choose a patient</option>'+patients.map(p=>`<option value="${p.id}">${esc(p.patient_number)} — ${esc(p.surname+" "+(p.other_names||""))}</option>`).join("");
      if(currentPatient)$("#screen-patient").value=currentPatient.id;
      $("#nurse-name").value=currentProfile.full_name||"";
      const date=new Date();date.setMinutes(date.getMinutes()-date.getTimezoneOffset());$("#screening-form [name=screening_date]").value=date.toISOString().slice(0,16);
    }catch(e){toast("Could not prepare screening form: "+e.message,true)}
  }
  async function saveScreening(e){
    e.preventDefault();const f=e.currentTarget,d=Object.fromEntries(new FormData(f).entries()),btn=f.querySelector('[type=submit]');btn.disabled=true;
    const number=(x)=>x===""||x===undefined?null:Number(x);
    try{
      if(!d.patient_id)throw new Error("Select a patient.");
      const payload={patient_id:d.patient_id,screening_date:new Date(d.screening_date).toISOString(),nurse_name:d.nurse_name||currentProfile.full_name,
        bp1_systolic:number(d.bp1_systolic),bp1_diastolic:number(d.bp1_diastolic),bp2_systolic:number(d.bp2_systolic),bp2_diastolic:number(d.bp2_diastolic),bp3_systolic:number(d.bp3_systolic),bp3_diastolic:number(d.bp3_diastolic),
        final_systolic:number(d.final_systolic),final_diastolic:number(d.final_diastolic),bp_classification:d.bp_classification||null,
        fbs_result:number(d.fbs_result),fbs_reference_range:d.fbs_reference_range||null,rbs_result_1:number(d.rbs_result_1),rbs_reference_range_1:d.rbs_reference_range_1||null,rbs_result_2:number(d.rbs_result_2),rbs_reference_range_2:d.rbs_reference_range_2||null,
        clinical_comments:d.clinical_comments||null,created_by:currentUser.id,authorization_status:"pending"};
      const row=await requireData(sb.from("screenings").insert(payload).select().single());
      currentPatient=null;f.reset();toast("Screening saved. It is pending authorisation.");await openScreening(row.id);
    }catch(err){toast("Could not save screening: "+err.message,true)}finally{btn.disabled=false}
  }
  async function loadScreenings(){
    try{screeningCache=await requireData(sb.from("screenings").select("*,patient:patients(id,patient_number,surname,other_names)").order("screening_date",{ascending:false}).limit(1000));renderScreenings()}
    catch(e){toast("Could not load screenings: "+e.message,true)}
  }
  function renderScreenings(){
    const q=($("#screening-search").value||"").toLowerCase(),st=$("#status-filter").value;
    const rows=screeningCache.filter(s=>`${s.patient?.patient_number||""} ${s.patient?.surname||""} ${s.patient?.other_names||""}`.toLowerCase().includes(q)&&(!st||s.authorization_status===st));
    $("#screenings-table").innerHTML=rows.length?rows.map(s=>`<tr><td><strong>${esc((s.patient?.surname||"")+" "+(s.patient?.other_names||""))}</strong><br><small>${esc(s.patient?.patient_number||"")}</small></td><td>${new Date(s.screening_date).toLocaleDateString()}</td><td>${val(s.final_systolic)}/${val(s.final_diastolic)}</td><td>FBS ${val(s.fbs_result)} / RBS ${val(s.rbs_result_1)}</td><td>${status(s.authorization_status)}</td><td><button class="table-action" data-screen="${s.id}">Open</button></td></tr>`).join(""):`<tr><td colspan="6" class="empty">No screening records found.</td></tr>`;
    bindScreenButtons();
  }
  function bindScreenButtons(){$$("[data-screen]").forEach(b=>b.onclick=()=>openScreening(b.dataset.screen))}
  async function openScreening(id){
    try{
      currentScreening=await requireData(sb.from("screenings").select("*,patient:patients(*)").eq("id",id).single());
      const s=currentScreening,p=s.patient;
      $("#screening-detail-subtitle").textContent=`${p.surname} ${p.other_names||""} · ${p.patient_number} · ${fmtDate(s.screening_date)}`;
      const adminApprove=currentProfile.role==="admin"&&s.authorization_status!=="approved"?`<button class="btn primary" id="approve-report">Approve report</button>`:"";
      $("#screening-detail-content").innerHTML=`<article class="report-card"><div class="report-header"><div><h3>NILLOC MEDICAL CENTER</h3><p class="muted">Your Window to the Heart.</p></div><div style="text-align:right"><strong>SCREENING REPORT</strong><p class="muted">${esc(fmtDate(s.screening_date))}</p></div></div>
        <div class="report-section"><h4>PATIENT DETAILS</h4><div class="report-grid"><p><b>Name:</b> ${esc(p.surname+" "+(p.other_names||""))}</p><p><b>Patient ID:</b> ${esc(p.patient_number)}</p><p><b>Age:</b> ${val(p.age)}</p><p><b>Gender:</b> ${val(p.gender)}</p><p><b>Email:</b> ${esc(p.email||"—")}</p><p><b>WhatsApp:</b> ${esc(p.whatsapp_number||"—")}</p></div></div>
        <div class="report-section"><h4>BLOOD PRESSURE</h4><div class="report-grid">${[1,2,3].map(i=>`<p><b>Reading ${i}:</b> ${val(s["bp"+i+"_systolic"])}/${val(s["bp"+i+"_diastolic"])} mmHg</p>`).join("")}<p><b>Recorded result:</b> ${val(s.final_systolic)}/${val(s.final_diastolic)} mmHg</p><p><b>Classification:</b> ${esc(s.bp_classification||"Not classified")}</p></div></div>
        <div class="report-section"><h4>BLOOD SUGAR</h4><div class="report-grid"><p><b>FBS:</b> ${val(s.fbs_result)} mmol/L</p><p><b>FBS reference:</b> ${esc(s.fbs_reference_range||"—")}</p><p><b>RBS:</b> ${val(s.rbs_result_1)} mmol/L</p><p><b>RBS reference:</b> ${esc(s.rbs_reference_range_1||"—")}</p><p><b>Second RBS:</b> ${val(s.rbs_result_2)} mmol/L</p><p><b>Second reference:</b> ${esc(s.rbs_reference_range_2||"—")}</p></div></div>
        <div class="report-section"><h4>CLINICAL COMMENTS / FOLLOW-UP</h4><p>${esc(s.clinical_comments||"No comments entered.")}</p></div>
        <div class="report-section"><h4>REPORT AUTHORISATION</h4><div class="report-grid"><p><b>Nurse:</b> ${esc(s.nurse_name||"—")}</p><p><b>Status:</b> ${esc(s.authorization_status)}</p><p><b>Authorised by:</b> ${esc(s.authorized_by||"—")}</p></div></div>
        <div class="inline-actions">${adminApprove}<span class="muted">PDF download is available for approved reports only.</span></div></article>`;
      $("#download-pdf").disabled=s.authorization_status!=="approved";
      $("#download-pdf").title=s.authorization_status!=="approved"?"Report must be approved first":"Download PDF";
      const approve=$("#approve-report");if(approve)approve.onclick=approveCurrentReport;
      go("screening-details");
    }catch(e){toast("Could not open screening: "+e.message,true)}
  }
  async function approveCurrentReport(){
    if(!currentScreening||currentProfile.role!=="admin")return;
    if(!confirm("Approve this screening report for patient release? Confirm that the clinical content has been reviewed."))return;
    try{
      await requireData(sb.from("screenings").update({authorization_status:"approved",authorized_by:currentUser.id,authorized_at:new Date().toISOString()}).eq("id",currentScreening.id));
      toast("Report approved.");await openScreening(currentScreening.id);
    }catch(e){toast("Approval failed: "+e.message,true)}
  }
  function downloadReport(){
    const s=currentScreening;if(!s||s.authorization_status!=="approved"){toast("Only approved reports can be downloaded.",true);return}
    const p=s.patient,{jsPDF}=window.jspdf,doc=new jsPDF();
    const navy=[11,31,51],teal=[1,185,206];let y=20;
    doc.setFillColor(...navy);doc.rect(0,0,210,37,"F");doc.setTextColor(255,255,255);doc.setFont("helvetica","bold");doc.setFontSize(19);doc.text("NILLOC MEDICAL CENTER",15,17);doc.setFontSize(9);doc.setFont("helvetica","normal");doc.text("Your Window to the Heart.",15,25);doc.text("PATIENT SCREENING REPORT",195,17,{align:"right"});
    y=49;doc.setTextColor(...navy);doc.setFont("helvetica","bold");doc.setFontSize(13);doc.text("PATIENT DETAILS",15,y);y+=8;doc.setFont("helvetica","normal");doc.setFontSize(10);
    const line=(label,value)=>{doc.text(label,15,y);doc.text(String(value??"—"),65,y);y+=7};
    line("Patient name",p.surname+" "+(p.other_names||""));line("Patient number",p.patient_number);line("Age / Gender",`${p.age??"—"} / ${p.gender??"—"}`);line("Screening date",fmtDate(s.screening_date));
    y+=4;doc.setDrawColor(...teal);doc.line(15,y,195,y);y+=10;doc.setFont("helvetica","bold");doc.text("BLOOD PRESSURE",15,y);y+=8;doc.setFont("helvetica","normal");
    [1,2,3].forEach(i=>line(`Reading ${i}`,`${s["bp"+i+"_systolic"]??"—"} / ${s["bp"+i+"_diastolic"]??"—"} mmHg`));
    line("Recorded result",`${s.final_systolic??"—"} / ${s.final_diastolic??"—"} mmHg`);line("Classification",s.bp_classification||"Not classified");
    y+=4;doc.setDrawColor(...teal);doc.line(15,y,195,y);y+=10;doc.setFont("helvetica","bold");doc.text("BLOOD SUGAR",15,y);y+=8;doc.setFont("helvetica","normal");
    line("FBS",`${s.fbs_result??"—"} mmol/L`);line("FBS reference",s.fbs_reference_range||"—");line("RBS",`${s.rbs_result_1??"—"} mmol/L`);line("RBS reference",s.rbs_reference_range_1||"—");if(s.rbs_result_2!==null)line("Second RBS",`${s.rbs_result_2} mmol/L`);
    y+=4;if(y>245){doc.addPage();y=20}doc.setDrawColor(...teal);doc.line(15,y,195,y);y+=10;doc.setFont("helvetica","bold");doc.text("CLINICAL COMMENTS / FOLLOW-UP",15,y);y+=7;doc.setFont("helvetica","normal");
    const comments=doc.splitTextToSize(s.clinical_comments||"No comments entered.",180);doc.text(comments,15,y);y+=comments.length*5+12;
    if(y>260){doc.addPage();y=20}doc.setFont("helvetica","bold");doc.text("REPORT AUTHORISATION",15,y);y+=8;doc.setFont("helvetica","normal");doc.text(`Nurse: ${s.nurse_name||"—"}`,15,y);y+=7;doc.text(`Authorised on: ${fmtDate(s.authorized_at)}`,15,y);
    doc.setFontSize(8);doc.setTextColor(110,120,130);doc.text("Confidential patient health information. Share only with the patient or an authorised recipient.",105,285,{align:"center"});
    const safe=(p.patient_number||"patient").replace(/[^a-z0-9-_]/gi,"_");doc.save(`NILLOC-${safe}-screening-report.pdf`);
  }
  async function loadStaff(){
    if(currentProfile.role!=="admin")return;
    try{const rows=await requireData(sb.from("profiles").select("*").order("created_at",{ascending:false}));$("#staff-table").innerHTML=rows.map(r=>`<tr><td>${esc(r.full_name)}</td><td>${esc(r.role)}</td><td><small>${esc(r.id)}</small></td></tr>`).join("")}
    catch(e){toast("Could not load staff: "+e.message,true)}
  }
  init();
})();