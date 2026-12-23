// Motivation vs Logic:
// Motivation: many jobs are found on sites the app does not search, and copying each one across by hand loses the description.
// Logic: a bookmark the person clicks reads only the page in front of them and opens our save form with it. The details travel after the "#",
// which browsers do not send to any server, and nothing is saved until the person presses the button.

export type SharedJob = { title: string; company: string; location: string; salary: string; url: string; description: string; problem: string };

/** The bookmark's code. Written out by hand, because a compiler may rename or rely on things the other site does not have. */
export function bookmarklet(origin: string, basePath = ""): string {
  const code = `(function(){var c=function(s,n){return String(s||'').trim().slice(0,n)};
var find=function(v){if(Array.isArray(v)){for(var i=0;i<v.length;i++){var f=find(v[i]);if(f)return f}return null}if(!v||typeof v!=='object')return null;return [].concat(v['@type']).indexOf('JobPosting')>-1?v:find(v['@graph'])};
var j={};var tags=document.querySelectorAll('script[type="application/ld+json"]');for(var i=0;i<tags.length;i++){try{var f=find(JSON.parse(tags[i].textContent));if(f){j=f;break}}catch(e){}}
var plain=function(h){return String(h||'').replace(/<(br|\\/p|\\/li|\\/h[1-6])[^>]*>/gi,'\\n').replace(/<[^>]+>/g,'').replace(/&nbsp;/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&')};
var at=([].concat(j.jobLocation||[])[0]||{}).address||{};var org=j.hiringOrganization||{};var body=document.querySelector('main,article')||document.body;
var d={title:c(j.title||document.title,200),company:c(typeof org==='string'?org:org.name,200),location:c([at.addressLocality,at.addressRegion].filter(Boolean).join(', '),200),url:c(location.href,2000),description:c(String(window.getSelection())||plain(j.description)||body.innerText,20000)};
window.open(${JSON.stringify(`${origin}${basePath}/jobs/save#job=`)}+encodeURIComponent(JSON.stringify(d)),'_blank')})()`;
  return `javascript:${encodeURIComponent(code.replace(/\n/g, ""))}`;
}

const field = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** What a bookmark sent. It comes from another site, so it is only ever shown in the form for the person to check. */
export function readShared(hash: string): SharedJob | null {
  if (!hash.startsWith("#job=")) return null;
  try {
    const data = JSON.parse(decodeURIComponent(hash.slice(5))) as Record<string, unknown>;
    const url = field(data.url, 2_000);
    const job = { title: field(data.title, 200), company: field(data.company, 200), location: field(data.location, 200), salary: field(data.salary, 120), url: /^https?:\/\//i.test(url) ? url : "", description: field(data.description, 20_000), problem: "" };
    return job.title || job.description ? job : null;
  } catch {
    return null;
  }
}
