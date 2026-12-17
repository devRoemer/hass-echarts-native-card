import{i as xe,I as _e,b as we,c as f,A as j,f as c,g as y,h as $e,v as ke,j as Se,k as Ae,m as Ce,C as X,n as I,o as J,p as ee,r as te,q as je,P as Oe,S as se,t as Le}from"./hass-echarts-native-card-core-DJ_ortPB.js";const Re={object:"expected an object ({ \u2026 })",unexpected:'unexpected "{c}"',function:"functions are not taken over; write them in YAML as EVAL: (see the wiki page EVAL)",code:'"{word}" is code, not a value',end:"the text ends too early",unclosed:"a text is not closed",expected:"expected {a} or {b}",name:"expected a name",colon:'expected ":" after {key}'};class K extends Error{constructor(e,s={},t){const i=Re[e].replace(/\{(\w+)\}/g,(a,n)=>s[n]??"");super(t===void 0?i:`${i} (line ${t})`),this.reason=e,this.vars=s,this.line=t}}function Ve(r){const e=r.trim().replace(/^(?:(?:var|let|const)\s+)?option\s*=\s*/,"").replace(/;\s*$/,"");let s;try{s=JSON.parse(e)}catch{s=new Pe(e).document()}if(!s||typeof s!="object"||Array.isArray(s))throw new K("object");return s}class Pe{constructor(e){this.s=e,this.i=0}document(){const e=this.value();return this.space(),this.i<this.s.length&&this.fail("unexpected",{c:this.s[this.i]}),e}fail(e,s={}){throw new K(e,s,this.s.slice(0,this.i).split(`
`).length)}space(){for(;;){const e=this.s.slice(this.i),s=/^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(e);if(!s)return;this.i+=s[0].length}}value(){this.space();const e=this.s[this.i];if(e==="{")return this.object();if(e==="[")return this.array();if(e==='"'||e==="'"||e==="`")return this.string();const s=/^[-+]?(?:0x[0-9a-f]+|(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/i.exec(this.s.slice(this.i));if(s)return this.i+=s[0].length,Number(s[0]);const t=this.word();if(t==="true")return!0;if(t==="false")return!1;if(t==="null"||t==="undefined")return null;(t==="function"||this.s.slice(this.i).trimStart().startsWith("=>"))&&this.fail("function"),t&&this.fail("code",{word:t}),e===void 0&&this.fail("end"),this.fail("unexpected",{c:e})}word(){const e=/^[A-Za-z_$][\w$.]*/.exec(this.s.slice(this.i));return e?(this.i+=e[0].length,e[0]):""}string(){const e=this.s[this.i++];let s="";for(;this.i<this.s.length&&this.s[this.i]!==e;){const t=this.s[this.i++];if(t!=="\\"){s+=t;continue}const i=this.s[this.i++];i==="u"?(s+=String.fromCharCode(parseInt(this.s.slice(this.i,this.i+4),16)),this.i+=4):s+={n:`
`,t:"	",r:"\r",b:"\b",f:"\f",v:"\v",0:"\0"}[i]??i}return this.s[this.i]!==e&&this.fail("unclosed"),this.i++,s}array(){this.i++;const e=[];for(;;){if(this.space(),this.s[this.i]==="]")return this.i++,e;e.push(this.value()),this.space(),this.s[this.i]===","?this.i++:this.s[this.i]!=="]"&&this.fail("expected",{a:'","',b:'"]"'})}}object(){this.i++;const e={};for(;;){if(this.space(),this.s[this.i]==="}")return this.i++,e;const s=this.s[this.i],t=s==='"'||s==="'"?this.string():this.word()||this.number();t||this.fail("name"),this.space(),this.s[this.i]!==":"&&this.fail("colon",{key:t}),this.i++,e[t]=this.value(),this.space(),this.s[this.i]===","?this.i++:this.s[this.i]!=="}"&&this.fail("expected",{a:'","',b:'"}"'})}}number(){const e=/^\d+/.exec(this.s.slice(this.i));return e?(this.i+=e[0].length,e[0]):""}}const q=["line","area","step","smooth","bar","scatter","custom","boxplot","candlestick","heatmap"],Ee=["line","area","step","smooth","bar","scatter"],O=["line","area","step","smooth","bar"],P="total",D=["pie","donut","gauge","funnel"],ie={boxplot:"box",candlestick:"ohlc",custom:"range"},Ne={boxplot:"1d",candlestick:"1d",custom:"1h"},ze=["#5070dd","#b6d634","#505372","#ff994d","#0ca8df","#ffd10a","#fb628b","#785db0","#3fbe95"],T=["40%","70%"],re=["scatter","effectScatter","line"],Me=["line","area","step","smooth","scatter"],He=["1h","6h","24h","7d","30d","start:day","start:week","start:month"],W="yaml",Ie=["live","manual","1m","5m","15m","1h"],Je=["span","refresh","time_zone","height","tap_action","hold_action"],A=(r,e)=>{const s=`type.${e}`;return J(s)?c(r,s):e};function g(r){const e=r.type??"line";return e==="line"?r.step?"step":r.smooth?"smooth":r.areaStyle?"area":"line":e==="pie"&&Array.isArray(r.radius)&&!["0","0%"].includes(String(r.radius[0]))?"donut":e}function L(r,e){const s={area:"line",step:"line",smooth:"line"}[e]??e,t={...r,type:s};for(const[a,n]of[["area","areaStyle"],["step","step"],["smooth","smooth"]])e!==a&&delete t[n];if(O.includes(e)||delete t.stack,f(t.data)){const a={...t.data};s!=="heatmap"&&delete a.pivot,re.includes(s)||delete a.x,t.data=a}e==="area"&&(t.areaStyle??={}),e==="step"&&(t.step??="end"),e==="smooth"&&(t.smooth??=!0);const i=t.data;if(f(i)){const a=i.group?.func;if(ie[e])t.data={...i,group:{...i.group??{},every:i.group?.every??Ne[e],func:ie[e]}};else if(e==="heatmap"){const n=a&&a!=="raw"&&!U.includes(a);t.data={...i,pivot:i.pivot??"day",group:{every:i.pivot?i.group?.every??"1h":"1h",func:n?a:"avg"}}}else a&&U.includes(a)&&(t.data={...i,group:{every:i.group.every,func:"avg"}})}return t}function ae(r,e){const s=r.filter(i=>f(i?.data)).map(i=>{const a={};i.name!==void 0&&(a.name=i.name),i.itemStyle?.color!==void 0&&(a.itemStyle={color:i.itemStyle.color});const{group:n,offset:o,pivot:l,x:h,...d}=i.data;return d.stat==="change"&&d.reduce===void 0&&(d.reduce="sum"),Object.keys(a).length?{value:d,...a}:d}),t=r.filter(i=>!f(i?.data));return[oe({},e,s),...t]}function oe(r,e,s){const t={...r,type:e==="donut"?"pie":e,data:s},i=Array.isArray(t.radius)?t.radius[1]:t.radius;return e==="donut"&&g(t)!=="donut"?t.radius=i===void 0?T:[T[0],i]:e==="pie"&&Array.isArray(t.radius)&&(JSON.stringify(t.radius)===JSON.stringify(T)||i===void 0?delete t.radius:t.radius=i),e!=="pie"&&e!=="donut"&&delete t.radius,e!=="gauge"&&(delete t.min,delete t.max),t}function B(r){if(delete r.xAxis,delete r.yAxis,delete r.dataZoom,delete r.visualMap,r.tooltip?.trigger==="axis"){const{trigger:e,...s}=r.tooltip;Object.keys(s).length?r.tooltip=s:delete r.tooltip}}function ne(r){const e=10**Math.floor(Math.log10(r));return[1,2,2.5,5,10].map(s=>s*e).find(s=>s>=r)}function le(r){const e=r.filter(n=>n!==void 0);if(!e.length||e.every(n=>n.attributes?.unit_of_measurement==="%"))return{};const s=e.map(n=>Number(n.state)).filter(Number.isFinite),t=Math.max(0,...s)*1.5,i=Math.min(0,...s)*1.5,a={};return i<0&&(a.min=-ne(-i)),(t>100||i===0&&t>0&&t<10)&&(a.max=ne(t)),a}function ce(r,e){const[s,...t]=r;return[...(Array.isArray(s?.data)?s.data:s?.data&&typeof s.data=="object"?[s.data]:[]).filter(i=>f(i)||f(i?.value)).map(i=>{const a=f(i)?i:i.value,{reduce:n,...o}=a,l={data:o};return!f(i)&&i?.name!==void 0&&(l.name=i.name),!f(i)&&i?.itemStyle?.color!==void 0&&(l.itemStyle={color:i.itemStyle.color}),L(l,e)}),...t]}function F(r,e,s,t=!0){const i=[...e,...t?D:[]];s&&!i.includes(s)&&i.push(s);const a=c(r,"type.whole_chart");return i.map(n=>({value:n,label:D.includes(n)?`${A(r,n)} (${a})`:A(r,n)}))}function Ke(r){return r?[{name:"title",selector:{text:{}}}]:[]}const qe="M19,4H15.5L14.5,3H9.5L8.5,4H5V6H19M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19Z",De="M21,11H3V9H21V11M21,13H3V15H21V13Z";async function Te(){try{await(await(await window.loadCardHelpers?.())?.createCardElement?.({type:"entities",entities:[]}))?.constructor?.getConfigElement?.()}catch{}}const We="M13,20H11V8L5.5,13.5L4.08,12.08L12,4.16L19.92,12.08L18.5,13.5L13,8V20Z",Be="M11,4H13V16L18.5,10.5L19.92,11.92L12,19.84L4.08,11.92L5.5,10.5L11,16V4Z";function Fe(r,e,s=[],t=!1){const i={name:"entity",selector:{entity:{multiple:!0}}},a={name:"name",selector:{text:{}},...t?{disabled:!0}:{}},n={name:"color",selector:{color_rgb:{}}};return[i,{type:"grid",name:"",column_min_width:"120px",schema:[a,...r?[{name:"type",selector:{select:{mode:"dropdown",options:r}}}]:[],n]},...e?[{name:"stack",selector:{boolean:{}}}]:[],...s]}const Ze=[{name:"entity",selector:{entity:{}}}];function Ue(r){return[{name:"type",selector:{select:{mode:"dropdown",options:r}}}]}const E={entity:"series.entity",name:"series.name",type:"series.type",color:"series.color",stack:"series.stack",value:"series.value",reduce:"data.reduce",more:"data.more",attribute:"data.attribute",combine:"data.combine",source:"data.source",period:"data.period",stat:"data.stat",group_every:"data.group_every",group_func:"data.group_func",offset:"data.offset",fill:"data.fill"},he={group_every:"data.group_every.helper",offset:"data.offset.helper",stack:"series.stack.helper"},Ye=["last","avg","min","max","sum"],Ge=["auto","history","statistics"],Z=["","raw","5m","15m","1h","1d","1w","1mo"],U=["box","ohlc","range"],Qe=["avg","min","max","sum","first","last","median","delta","increase","diff"],Xe=["","-1h","-1d","-1w"],et=["null","last","zero"];function tt(r,e){if(!(e instanceof K))return String(e?.message??e);const s=c(r,`paste.${e.reason}`,e.vars);return e.line===void 0?s:c(r,"paste.line",{error:s,n:e.line})}const de=r=>{try{return(typeof r=="string"||typeof r=="number")&&Le(r)===0}catch{return!1}},pe=r=>typeof r=="number"&&Number.isFinite(r)?I(r):String(r);function Y(r,e,s={}){const t={...s,...r},i={attribute:t.attribute??"",fill:t.fill===void 0?ee(te(t.source,t.attribute)):String(t.fill)};return Array.isArray(t.ha_entity)&&(i.combine=t.combine??"sum"),e||(i.reduce=t.reduce??"last"),(e||i.reduce!=="last")&&(i.source=t.attribute!==void 0&&t.source!=="state"&&t.source!=="service"?"history":t.source??"auto",i.period=t.period??"hour",i.stat=t.stat??""),e&&(i.group_every=t.group?.every!==void 0?pe(t.group.every):t.group?.func==="raw"?"raw":"",i.group_func=t.group?.func??"avg",i.offset=t.offset===void 0||de(t.offset)?"":pe(t.offset),t.pivot!==void 0&&(i.pivot=t.pivot)),i}function ue(r,e,s,t={}){const i={...r},a=o=>o in s&&s[o]!==e[o],n=(o,l,h)=>{const d=t[o]!==void 0&&t[o]!==l;l==null||h.includes(l)&&!(d&&l!=="")?delete i[o]:i[o]=l};if(a("attribute")&&n("attribute",s.attribute,["",null]),a("combine")&&n("combine",s.combine,["sum",""]),a("reduce")&&(n("reduce",s.reduce,["last",""]),s.reduce==="last"))for(const o of["source","period","stat"])delete i[o];if(a("source")&&(n("source",s.source,["auto",""]),s.source==="history"?(delete i.period,delete i.stat):s.source!=="statistics"&&(i.stat==="change"||i.stat==="sum")&&delete i.stat),a("fill")){const o={...t,...i};n("fill",s.fill,[ee(te(o.source,o.attribute)),""])}if(a("period")&&n("period",s.period,["hour",""]),a("stat")&&n("stat",s.stat,[""]),a("offset")&&(!s.offset&&t.offset!==void 0&&!de(t.offset)?i.offset="0s":n("offset",s.offset,["",null])),a("group_every")||a("group_func")){const o=s.group_every?String(s.group_every):"",l=s.group_func||"avg";if(me(e)&&(o===""||o==="raw"))return i;o==="raw"?i.group={func:"raw"}:o?i.group={every:o,func:l==="raw"?"avg":l}:delete i.group}return i}function st(r,e,s){const t=[...r];return typeof e=="string"&&e!==""&&!t.includes(e)&&t.push(e),t.map(i=>({value:i,label:s(i)}))}const _=(r,e,s)=>J(e)?c(r,e):s;function it(r,e,s,t={}){const i=(o,l,h,d=!1)=>({select:{mode:"dropdown",...d?{custom_value:!0}:{},options:st(o,l,h)}}),a=[],n=[{name:"attribute",selector:s?{attribute:{entity_id:s}}:{text:{}}}];if("combine"in e&&a.push({name:"combine",selector:i([...je],e.combine,o=>_(r,`combine.${o}`,o))}),"reduce"in e&&a.push({name:"reduce",selector:i(Ye,e.reduce,o=>_(r,`reduce.${o}`,o))}),"source"in e){const o=e.attribute?["history"]:Ge;if(a.push({name:"source",selector:i(o,e.source,l=>_(r,`source.${l}`,l))}),e.source==="statistics"||e.source==="auto"){const l={type:"grid",name:"",schema:[{name:"period",selector:i([...Oe],e.period,h=>_(r,`period.${h}`,h))},{name:"stat",selector:i(t.stat===void 0?["",...se]:[...se],e.stat,h=>_(r,`stat.${h||"auto"}`,h))}]};e.source==="statistics"?a.push(l):n.push(l)}}if("group_every"in e){const o=G(r,e,t),l=d=>({select:{mode:"dropdown",custom_value:!0,options:Q(d)}}),h=[{name:"group_every",selector:l(o.group_every)}];e.group_every&&e.group_every!=="raw"&&!N(e)&&h.push({name:"group_func",selector:i(Qe,e.group_func,d=>_(r,`func.${d}`,d))}),a.push({type:"grid",name:"",schema:h}),n.push({name:"offset",selector:l(o.offset)})}return n.push({name:"fill",selector:i(et,e.fill,o=>_(r,`fill.${o}`,o))}),[...a,{name:"more",type:"expandable",flatten:!0,schema:n}]}const N=r=>U.includes(String(r.group_func))&&r.group_every!=="",me=r=>N(r)||r.pivot!==void 0&&r.group_every!==""&&r.group_every!=="raw";function G(r,e,s={}){const t=(o,l)=>typeof l=="string"&&l!==""&&!o.includes(l)?[...o,l]:o,i=me(e)?Z.filter(o=>o!==""&&o!=="raw"):s.group!==void 0?Z.filter(o=>o!==""):Z,a=o=>o==="raw"?c(r,"func.raw"):o?c(r,"group.every",{d:o}):c(r,"group.none"),n=o=>o?_(r,`offset.${o}`,o):c(r,"offset.none");return{group_every:t(i,e.group_every).map(o=>({key:o,label:a(o)})),offset:t(Xe,e.offset).map(o=>({key:o,label:n(o)}))}}function rt(r,e,s={}){if(!("group_every"in e))return e;const t=G(r,e,s);return{...e,group_every:R(t.group_every,String(e.group_every)),offset:R(t.offset,String(e.offset))}}function at(r,e,s,t={}){if(!("group_every"in e))return s;const i=G(r,e,t),a={...s};return"group_every"in s&&(a.group_every=V(i.group_every,s.group_every??"")),"offset"in s&&(a.offset=V(i.offset,s.offset??"")),a}function ot(r){const e=document.createElement("canvas").getContext?.("2d");if(!e)return;e.fillStyle="#010203",e.fillStyle=r;const s=String(e.fillStyle);return s!=="#010203"&&s.startsWith("#")?s:void 0}function C(r){if(typeof r!="string")return;const e=/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(r.trim())??/^#([0-9a-f]{6})$/i.exec(ot(r.trim())??"");if(!e)return;const s=e[1].length===3?[...e[1]].map(t=>t+t).join(""):e[1];return[0,2,4].map(t=>parseInt(s.slice(t,t+2),16))}const z=r=>"#"+r.map(e=>Math.round(e).toString(16).padStart(2,"0")).join("");function M(r){if(r===void 0)return"24h";if(typeof r=="number"&&Number.isFinite(r))return I(r);if(typeof r=="string")return r;if(r&&typeof r=="object"){const e=Object.keys(r),s=r.start;return e.length===1&&typeof s=="string"?`start:${s}`:W}}const Q=r=>r.map(({label:e})=>({value:e,label:e})),R=(r,e)=>e===void 0?void 0:r.find(s=>s.key===e)?.label??e,V=(r,e)=>{if(typeof e!="string")return e;const s=r.find(t=>t.label===e);if(s)return s.key;for(const t of r){const i=t.label.indexOf(t.key);if(!t.key||i<0)continue;const a=t.label.slice(0,i),n=t.label.slice(i+t.key.length);if((a||n)&&e.startsWith(a)&&e.endsWith(n)&&e.length>a.length+n.length)return e.slice(a.length,e.length-n.length).trim()}return e};function fe(r,e){const s=i=>{if(i===W)return c(r,"span.yaml");if(i.startsWith("start:")){const a=i.slice(6);return J(`span.start.${a}`)?c(r,`span.start.${a}`):i}return c(r,"span.last",{d:i})},t=[...He];return e!==void 0&&!t.includes(e)&&t.push(e),t.map(i=>({key:i,label:s(i)}))}function H(r){return r===void 0?"live":typeof r=="number"&&Number.isFinite(r)?I(r):String(r)}function ye(r,e){const s=i=>i==="live"?c(r,"refresh.live"):i==="manual"?c(r,"refresh.manual"):c(r,"refresh.every",{d:i}),t=[...Ie];return t.includes(e)||t.push(e),t.map(i=>({key:i,label:s(i)}))}function nt(r,e){const s=e.time_zone,t=[...["auto","local","server"].map(i=>({value:i,label:c(r,`time_zone.${i}`)}))];return s&&!["auto","local","server"].includes(s)&&t.push({value:s,label:s}),[{name:"span",selector:{select:{mode:"dropdown",custom_value:!0,options:Q(fe(r,M(e.span)))}}},{name:"more",type:"expandable",flatten:!0,schema:[{name:"refresh",selector:{select:{mode:"dropdown",custom_value:!0,options:Q(ye(r,H(e.refresh)))}}},{name:"time_zone",selector:{select:{mode:"dropdown",options:t}}},{name:"height",selector:{number:{min:50,step:10,mode:"box",unit_of_measurement:"px"}}},{name:"tap_action",selector:{ui_action:{default_action:"more-info"}}},{name:"hold_action",selector:{ui_action:{default_action:"more-info"}}}]}]}const ge={span:"option.span",refresh:"option.refresh",time_zone:"option.time_zone",height:"option.height",more:"option.more",tap_action:"option.tap_action",hold_action:"option.hold_action"},ve={span:"option.span.helper",refresh:"option.refresh.helper",height:"option.height.helper"};class be extends xe{constructor(){super(...arguments),this.open=new Set,this.addData={}}static{this.properties={hass:{attribute:!1},_config:{state:!0},_error:{state:!0},_yamlInvalid:{state:!0},_paste:{state:!0},_pasteError:{state:!0}}}get sortable(){return customElements.get("ha-sortable")!==void 0}connectedCallback(){super.connectedCallback(),!this.sortable&&(Te(),customElements.whenDefined("ha-sortable").then(()=>this.requestUpdate()))}get series(){const e=this._config.echarts?.series;return Array.isArray(e)?e:e&&typeof e=="object"?[e]:[]}get items(){return this.series.length>0&&_e.includes(we(this.series[0]))}get commonKind(){const e=new Set(this.series.filter(t=>t&&typeof t=="object").map(g)),[s]=e;return e.size===1&&q.includes(s)&&s!=="heatmap"?s:"line"}get sharedStack(){const e=new Set(this.series.filter(t=>t&&typeof t=="object"&&t.stack!==void 0).map(t=>t.stack)),[s]=e;return e.size===1?s:void 0}get titleText(){const e=this._config.echarts?.title;if(Array.isArray(e))return;const s=e?.text;return s===void 0?"":typeof s=="string"&&!s.startsWith("EVAL:")?s:void 0}chartChanged(e){e.stopPropagation();const s=e.detail.value??{},t={...this._config.echarts??{}};if(this.titleText!==void 0&&(s.title??"")!==this.titleText){const{text:i,...a}=t.title??{};s.title&&(a.text=s.title),Object.keys(a).length?t.title=a:delete t.title}JSON.stringify(t)!==JSON.stringify(this._config.echarts??{})&&this.setOptions(t)}get itemList(){const e=this.series[0]?.data;return Array.isArray(e)?e:e&&typeof e=="object"?[e]:[]}get rows(){if(this.items){const e=this.itemList;return(Array.isArray(e)?e:[]).map((s,t)=>({index:t,ref:f(s)?s:f(s?.value)?s.value:void 0,entry:s&&typeof s=="object"?s:{},raw:s}))}return this.series.map((e,s)=>{const t=e&&typeof e=="object"?e:{};return{index:s,ref:f(t.data)?t.data:void 0,entry:t}})}setConfig(e){const s=this._config?this.rows.length:void 0;this._config=e;const t=e.echarts??{},i=JSON.stringify(t);if(this.initialOptions===void 0)this.initialOptions=t;else if(i!==this.knownOptions){const a=this.renderRoot?.querySelector("ha-yaml-editor");a?.setValue?a.setValue(t):this.initialOptions=t,this._yamlInvalid=!1,s!==this.rows.length&&(this.open=new Set)}this.knownOptions=i}get spanChoices(){return fe(this.hass,M(this._config.span))}get refreshChoices(){return ye(this.hass,H(this._config.refresh))}get formData(){const e=this._config;return{span:R(this.spanChoices,M(e.span)),refresh:R(this.refreshChoices,H(e.refresh)),time_zone:e.time_zone??"auto",height:e.height,tap_action:e.tap_action,hold_action:e.hold_action}}render(){if(!this.hass||!this._config)return j;const e=Ke(this.titleText!==void 0);return y`
      <p class="error error-top" role="alert" ?hidden=${!this._error}>${this._error??""}</p>
      <ha-form
        class="chart"
        ?hidden=${!e.length}
        .hass=${this.hass}
        .data=${{title:this.titleText??""}}
        .schema=${e}
        .computeLabel=${()=>c(this.hass,"editor.title")}
        @value-changed=${this.chartChanged}
      ></ha-form>
      <ha-form
        class="options"
        .hass=${this.hass}
        .data=${this.formData}
        .schema=${nt(this.hass,this._config)}
        .computeLabel=${s=>ge[s.name]?c(this.hass,ge[s.name]):s.name}
        .computeHelper=${s=>ve[s.name]?c(this.hass,ve[s.name]):void 0}
        @value-changed=${this.formChanged}
      ></ha-form>
      <div class="series">
        <p class="label">${c(this.hass,this.items?"series.title_items":"series.title")}</p>
        ${this.items?y`<ha-form
              class="kind"
              .hass=${this.hass}
              .data=${{type:g(this.series[0])}}
              .schema=${Ue(F(this.hass,q,g(this.series[0])))}
              .computeLabel=${()=>c(this.hass,"series.type")}
              @value-changed=${this.chartKindChanged}
            ></ha-form>`:j}
        ${this.renderRows()}
        <ha-form
          class="add"
          .hass=${this.hass}
          .data=${this.addData}
          .schema=${Ze}
          .computeLabel=${()=>c(this.hass,this.items?"series.add_item":"series.add")}
          @value-changed=${this.addPicked}
        ></ha-form>
      </div>
      <p class="label">
        ${c(this.hass,"echarts.title")}
        (<a href="https://echarts.apache.org/handbook/en/get-started/" target="_blank" rel="noreferrer">${c(this.hass,"echarts.guide")}</a>,
        <a href="https://echarts.apache.org/en/option.html" target="_blank" rel="noreferrer">${c(this.hass,"echarts.docs")}</a>).
        ${c(this.hass,"echarts.hint")}
      </p>
      <div class="paste-area">${this.renderPaste()}</div>
      <ha-yaml-editor .hass=${this.hass} .defaultValue=${this.initialOptions} @value-changed=${this.optionsChanged}></ha-yaml-editor>
      <p class="warning yaml-invalid" ?hidden=${!this._yamlInvalid}>${c(this.hass,"echarts.invalid")}</p>
      ${this._error?y`<p class="error">${this._error}</p>`:j}
    `}renderPaste(){return y`<div class="row-actions paste-actions">
        <button type="button" class="text-button paste-json" aria-haspopup="dialog" @click=${this.openPaste}>${c(this.hass,"echarts.paste")}</button>
      </div>
      <dialog class="paste-dialog" aria-labelledby="paste-title" @close=${this.pasteClosed}>
        <h2 id="paste-title">${c(this.hass,"echarts.paste_title")}</h2>
        <p class="paste-intro">${c(this.hass,"echarts.paste_intro")}</p>
        <textarea
          rows="12"
          spellcheck="false"
          .value=${this._paste??""}
          placeholder=${c(this.hass,"echarts.paste_placeholder")}
          aria-label=${c(this.hass,"echarts.paste_title")}
          @input=${e=>this._paste=e.target.value}
          @keydown=${e=>{e.key==="Enter"&&(e.ctrlKey||e.metaKey)&&this.applyPaste(this._paste??"","merge")}}
        ></textarea>
        <p class="error paste-error" role="alert" ?hidden=${!this._pasteError}>${this._pasteError??""}</p>
        <div class="paste-buttons">
          <button type="button" class="text-button paste-cancel" @click=${this.closePaste}>${c(this.hass,"echarts.paste_cancel")}</button>
          <span class="paste-spacer"></span>
          <button type="button" class="text-button paste-replace" ?disabled=${!this._paste?.trim()} @click=${()=>this.applyPaste(this._paste??"","replace")}>
            ${c(this.hass,"echarts.paste_replace")}
          </button>
          <button type="button" class="filled-button paste-merge" ?disabled=${!this._paste?.trim()} @click=${()=>this.applyPaste(this._paste??"","merge")}>
            ${c(this.hass,"echarts.paste_merge")}
          </button>
        </div>
      </dialog>`}async openPaste(){this._paste="",this._pasteError=void 0,await this.updateComplete;const e=this.renderRoot.querySelector("dialog.paste-dialog");e&&(e.open||e.showModal?.(),e.querySelector("textarea")?.focus())}closePaste(){this.renderRoot.querySelector("dialog.paste-dialog")?.close?.(),this.pasteClosed()}pasteClosed(){this._paste=void 0,this._pasteError=void 0}applyPaste(e,s){let t;try{t=Ve(e)}catch(h){this._pasteError=c(this.hass,"echarts.paste_error",{error:tt(this.hass,h)});return}this.closePaste();const i=t.echarts,a=!!i&&typeof i=="object"&&!Array.isArray(i),{type:n,...o}=a?t:{echarts:t},l=s==="merge"?$e(this._config,o):{...this._config,...o};("series"in o.echarts||s==="replace")&&(this.open=new Set),this.renderRoot.querySelector("ha-yaml-editor")?.setValue?.(l.echarts),this._yamlInvalid=!1,this.emit(l)}renderRows(){const e=this.rows,s=this.sortable&&e.length>1,t=this.items?this.series.slice(1).map((a,n)=>y`<p class="note">${c(this.hass,"series.hidden",{n:n+2,type:A(this.hass,a&&typeof a=="object"?g(a):"?")})}</p>`):[],i=y`<div class="rows">
      ${e.map(a=>y`<div class="item">
            ${s?y`<div
                  class="handle"
                  role="button"
                  tabindex="0"
                  title=${c(this.hass,"series.drag")}
                  aria-label=${c(this.hass,"series.drag")}
                  @keydown=${n=>this.handleKey(a.index,n)}
                >
                  <ha-svg-icon .path=${De}></ha-svg-icon>
                </div>`:j}
            ${this.renderRow(a)}
          </div>`)}
    </div>
    <div class="hidden-series">${t}</div>`;return s?y`<ha-sortable handle-selector=".handle" draggable-selector=".item" @item-moved=${this.rowMoved}>${i}</ha-sortable>`:i}async handleKey(e,s){const t=s.key==="ArrowUp"?-1:s.key==="ArrowDown"?1:0;if(!t)return;s.preventDefault();const i=e+t;i<0||i>=this.rows.length||(this.moveRow(e,t),await this.updateComplete,this.renderRoot.querySelectorAll(".rows > .item > .handle")[i]?.focus())}rowMoved(e){e.stopPropagation(),this.moveRow(e.detail.oldIndex,e.detail.newIndex-e.detail.oldIndex)}chartKindChanged(e){e.stopPropagation();const s=e.detail.value.type,t=this.rows[0];s&&(t||this.items)&&this.changeKind(t,s)}renderRow(e){if(!e.ref)return this.renderCustomRow(e);const s=e.entry.itemStyle?.color,t=C(s),i=typeof s=="string"?s:JSON.stringify(s),a=s!==void 0&&!t?c(this.hass,"series.color_other",{value:i.length>40?`${i.slice(0,39)}\u2026`:i}):void 0,n=g(e.entry),o=typeof e.entry.name=="string"?e.entry.name:"",l=e.entry.name!==null&&typeof e.entry.name=="object",h=Y(e.ref,!this.items,this._config.defaults??{}),d=Array.isArray(e.ref.ha_entity)?e.ref.ha_entity:[e.ref.ha_entity],b=!this.items&&O.includes(n),w={entity:d,name:o,...this.items?{}:{type:n},...b?{stack:e.entry.stack!==void 0}:{},...t?{color:t}:{},...rt(this.hass,h,this._config.defaults??{})},v=p=>p==="color"?a:p==="entity"?c(this.hass,this.items?"value.entity.helper":"series.entity.helper"):p==="name"&&l?c(this.hass,"span.yaml"):p==="source"&&h.attribute?c(this.hass,"data.source.attribute"):p==="group_every"&&h.group_func==="range"&&N(h)?c(this.hass,"data.group_every.range_helper"):p==="group_every"&&N(h)?c(this.hass,"data.group_every.shape_helper"):p==="group_every"&&h.pivot?c(this.hass,"data.group_every.pivot_helper"):he[p]?c(this.hass,he[p]):void 0,u=e.entry.stack!==void 0&&e.entry.stack!==P?` (${String(e.entry.stack)})`:"",x=d[0],k=this.hass.states?.[x]?.attributes?.friendly_name,$=o||(typeof k=="string"&&d.length===1?k:d.join(", ")),m=this.items?h.reduce!=="last"&&typeof h.reduce=="string"?_(this.hass,`reduce.${h.reduce}`,h.reduce):"":[A(this.hass,n),e.entry.stack!==void 0?c(this.hass,"series.stacked")+u:""].filter(Boolean).join(", "),S=[$===d.join(", ")?"":d.join(", "),m].filter(Boolean).join(" \xB7 ");return y`<ha-expansion-panel
      class="row"
      outlined
      .expanded=${this.open.has(e.index)}
      .header=${$}
      .secondary=${S}
      @expanded-changed=${p=>this.toggled(e.index,p)}
    >
      <span slot="leading-icon" class="dot" style="background: ${this.rowColor(e,t)}"></span>
      <div slot="icons">${this.rowButtons(e.index)}</div>
      <div class="body">
        <ha-form
          .hass=${this.hass}
          .data=${w}
          .schema=${Fe(this.items?void 0:F(this.hass,e.ref.x!==void 0?Me:q,n,e.ref.x===void 0),b,it(this.hass,h,x,this._config.defaults??{}),l)}
          .computeLabel=${p=>E[p.name]?c(this.hass,E[p.name]):p.name}
          .computeHelper=${p=>v(p.name)}
          @value-changed=${p=>this.seriesChanged(e,p)}
        ></ha-form>
        ${t?y`<div class="row-actions"><button type="button" class="reset-color" @click=${()=>this.resetColor(e)}>${c(this.hass,"series.color_reset")}</button></div>`:j}
      </div>
    </ha-expansion-panel>`}renderCustomRow(e){const s=e.entry,t=!this.items&&JSON.stringify(s).includes('"ha_entity"'),i=this.items?void 0:g(s),a=s.itemStyle?.color,n=C(a),o=s.name!==null&&typeof s.name=="object",l=typeof s.name=="string"?s.name:"",h=this.items?typeof e.raw=="number"?e.raw:typeof s.value=="number"?s.value:void 0:void 0,d=i===void 0||t?void 0:F(this.hass,Ee,i,!1),b=i!==void 0&&!t&&O.includes(i),w=[{type:"grid",name:"",column_min_width:"120px",schema:[{name:"name",selector:{text:{}},...o?{disabled:!0}:{}},...d?[{name:"type",selector:{select:{mode:"dropdown",options:d}}}]:[],{name:"color",selector:{color_rgb:{}}}]},...b?[{name:"stack",selector:{boolean:{}}}]:[],...h!==void 0?[{name:"value",selector:{number:{mode:"box",step:"any"}}}]:[]],v={name:l,...d?{type:i}:{},...b?{stack:s.stack!==void 0}:{},...n?{color:n}:{},...h!==void 0?{value:h}:{}},u=t?c(this.hass,"series.custom_deep"):c(this.hass,"series.custom"),x=l||(t&&i?A(this.hass,i):u),k=s.stack!==void 0&&s.stack!==P?` (${String(s.stack)})`:"",$=i?[A(this.hass,i),s.stack!==void 0?c(this.hass,"series.stacked")+k:""].filter(Boolean).join(", "):"",m=[x===u?"":u,$].filter(Boolean).join(" \xB7 "),S=h!==void 0?"":c(this.hass,t?"series.custom_deep_note":this.items?"value.custom_note":"series.custom_note");return y`<ha-expansion-panel
      class="row custom"
      outlined
      .expanded=${this.open.has(e.index)}
      .header=${x}
      .secondary=${m}
      @expanded-changed=${p=>this.toggled(e.index,p)}
    >
      <span slot="leading-icon" class="dot" style="background: ${this.rowColor(e,n)}"></span>
      <div slot="icons">${this.rowButtons(e.index)}</div>
      <div class="body">
        <ha-form
          .hass=${this.hass}
          .data=${v}
          .schema=${w}
          .computeLabel=${p=>E[p.name]?c(this.hass,E[p.name]):p.name}
          .computeHelper=${p=>p.name==="name"&&o?c(this.hass,"span.yaml"):p.name==="stack"?c(this.hass,"series.stack.helper"):void 0}
          @value-changed=${p=>this.customChanged(e,p)}
        ></ha-form>
        <p class="note custom-note" ?hidden=${!S}>${S}</p>
      </div>
    </ha-expansion-panel>`}customChanged(e,s){s.stopPropagation();const t=s.detail.value,i=e.entry,a=!(i.name!==null&&typeof i.name=="object")&&"name"in t&&(t.name??"")!==(typeof i.name=="string"?i.name:""),n=t.color&&JSON.stringify(C(i.itemStyle?.color))===JSON.stringify(t.color.map(Math.round)),o=t.color&&!n?z(t.color):void 0;let l=typeof e.raw=="number"?{value:e.raw}:{...i};if(a&&t.name?l.name=t.name:a&&delete l.name,o&&(l.itemStyle={...l.itemStyle??{},color:o}),this.items){typeof t.value=="number"&&Number.isFinite(t.value)&&(l.value=t.value),this.setItem(e.index,Object.keys(l).length===1&&typeof l.value=="number"?l.value:l);return}t.type&&t.type!==g(i)&&(l=L(l,t.type)),"stack"in t&&!!t.stack!=(i.stack!==void 0)&&(t.stack?l.stack=this.sharedStack??P:delete l.stack),this.setRows(this.series.map((h,d)=>d===e.index?l:h))}rowColor(e,s){if(s)return z(s);const t=e.entry.itemStyle?.color??e.entry.color;if(typeof t=="string"&&!t.startsWith("EVAL:"))return t;const i=this._config.echarts?.color,a=Array.isArray(i)&&i.length&&i.every(n=>typeof n=="string")?i:ze;return a[e.index%a.length]}toggled(e,s){s.target===s.currentTarget&&(s.stopPropagation(),s.detail?.expanded?this.open.add(e):this.open.delete(e))}rowButtons(e){const s=this.rows.length,t=(a,n,o,l,h=!1)=>y`<ha-icon-button
        class=${a}
        .label=${c(this.hass,n)}
        .path=${o}
        .disabled=${h}
        @click=${d=>{d.stopPropagation(),l()}}
        @keydown=${d=>{(d.key==="Enter"||d.key===" ")&&d.stopPropagation()}}
      ></ha-icon-button>`,i=s>1&&!this.sortable?[t("up","series.up",We,()=>this.moveRow(e,-1),e===0),t("down","series.down",Be,()=>this.moveRow(e,1),e===s-1)]:[];return i.push(t("remove",this.items?"series.remove_item":"series.remove",qe,()=>this.removeRow(e))),i}moveRow(e,s){const t=this.items?[...this.itemList]:[...this.series],i=e+s;if(s===0||i<0||i>=t.length)return;t.splice(i,0,...t.splice(e,1));const a=n=>n===e?i:s>0&&n>e&&n<=i?n-1:s<0&&n>=i&&n<e?n+1:n;this.open=new Set([...this.open].map(a)),this.setRows(t)}seriesChanged(e,s){s.stopPropagation();const t=s.detail.value;if(!this.items&&t.type&&this.changeKind(e,t.type))return;const i=this._config.defaults??{},a=Y(e.ref,!this.items,i),n=[t.entity??[]].flat().filter(m=>typeof m=="string"&&m!==""),o=n.length?n.length===1?n[0]:n:e.ref.ha_entity,l=ue({...e.ref,ha_entity:o},a,at(this.hass,a,t,i),i),h=typeof e.entry.name=="string"?e.entry.name:"",d=!(e.entry.name!==null&&typeof e.entry.name=="object")&&"name"in t&&(t.name??"")!==h;Array.isArray(o)?l.combine==="diff"&&o.length!==2&&delete l.combine:delete l.combine;const b=e.entry.itemStyle?.color,w=t.color&&JSON.stringify(C(b))===JSON.stringify(t.color.map(Math.round)),v=t.color&&!w?z(t.color):void 0;if(this.items){const m=f(e.entry)?{value:l}:{...e.entry,value:l};d&&t.name?m.name=t.name:d&&delete m.name,v&&(m.itemStyle={...m.itemStyle??{},color:v}),this.setItem(e.index,m);return}let u={...e.entry,data:l};v&&(u.itemStyle={...u.itemStyle??{},color:v}),d&&t.name?u.name=t.name:d&&delete u.name;const x=g(e.entry);t.type&&t.type!==x&&(u=L(u,t.type));const k=t.type!==void 0&&t.type!==x&&(t.type==="heatmap"||x==="heatmap");"stack"in t&&!!t.stack!=(e.entry.stack!==void 0)&&(t.stack?u.stack=this.sharedStack??P:delete u.stack);const $=this.series.map((m,S)=>S===e.index?u:m);if(k){const m={...this._config.echarts??{},series:$};B(m),this.setOptions(m)}else this.setRows($)}changeKind(e,s){const t=D.includes(s);if(!this.items&&!t)return!1;const i=this.items?g(this.series[0]):g(e.entry);if(s===i)return!1;let a;this.items&&t?a=[oe(this.series[0],s,this.itemList),...this.series.slice(1)]:this.items?a=ce(this.series,s):a=ae(this.series,s);const n={...this._config.echarts??{},series:a};if(this.items||B(n),s==="gauge"&&a[0].max===void 0&&a[0].min===void 0){const o=a[0].data.map(h=>f(h)?h:h?.value).filter(f).filter(h=>(h.reduce??"last")==="last").flatMap(h=>{const d=h.attribute??this._config.defaults?.attribute,b=[h.ha_entity].flat().map(v=>{const u=this.hass?.states?.[v];return d===void 0||!u?u:{state:String(u.attributes?.[d]),attributes:{}}});if(!Array.isArray(h.ha_entity)||(h.combine??"sum")!=="sum")return b;const w=b.reduce((v,u)=>v+Number(u?.state),0);return Number.isFinite(w)?[{state:String(w),attributes:b[0]?.attributes}]:[]}),l=le(o);a[0]={...a[0],...l}}return this.setOptions(n),!0}resetColor(e){if(!C(e.entry.itemStyle?.color))return;const{color:s,...t}=e.entry.itemStyle,i={...e.entry,itemStyle:t};Object.keys(t).length||delete i.itemStyle,this.items?this.setItem(e.index,i):this.setRows(this.series.map((a,n)=>n===e.index?i:a))}setItem(e,s){const t=[...this.itemList],i=s;t[e]=i&&typeof i=="object"&&Object.keys(i).length===1&&f(i.value)?i.value:s,this.setRows(t)}addPicked(e){e.stopPropagation();const s=e.detail?.value?.entity;typeof s!="string"||!s||(this.addData={},this.requestUpdate(),this.addRow(s))}addRow(e){const s={ha_entity:e};if(this.items){const o=this.itemList;this.open.add(o.length),this.setRows([...o,s]);return}this.open.add(this.series.length);const t=this.commonKind,i=this.series.find(o=>f(o?.data)&&o.data.x!==void 0)?.data.x,a=L({data:i!==void 0?{...s,x:i}:s},i!==void 0&&!re.includes(t)?"scatter":t),n=this.series.filter(o=>o&&typeof o=="object"&&O.includes(g(o))).every(o=>o.stack!==void 0)?this.sharedStack:void 0;n!==void 0&&O.includes(t)&&(a.stack=n),this.setRows([...this.series,a])}removeRow(e){const s=this.items?[...this.itemList]:[...this.series];s.splice(e,1),this.open=new Set([...this.open].filter(t=>t!==e).map(t=>t>e?t-1:t)),this.setRows(s)}setRows(e){const s=this.items?[{...this.series[0],data:e},...this.series.slice(1)]:e;this.setOptions({...this._config.echarts??{},series:s})}setOptions(e){this.renderRoot.querySelector("ha-yaml-editor")?.setValue?.(e),this._yamlInvalid=!1,this.emit({...this._config,echarts:e})}formChanged(e){e.stopPropagation();const s={...e.detail.value};s.span=V(this.spanChoices,s.span),s.refresh=V(this.refreshChoices,s.refresh);const t={...this._config};for(const i of Je){const a=s[i];if(i==="span"){if(a===W)continue;if(typeof a=="string"&&a.startsWith("start:")){t.span={start:a.slice(6)};continue}}a===void 0||a===""?delete t[i]:t[i]=a}t.span==="24h"&&delete t.span,t.refresh==="live"&&delete t.refresh,t.time_zone==="auto"&&delete t.time_zone,this.emit(t)}optionsChanged(e){e.stopPropagation(),this._yamlInvalid=e.detail.isValid===!1,!this._yamlInvalid&&this.emit({...this._config,echarts:e.detail.value??{}})}emit(e){try{const s=ke(e);Se(s.echarts,Ae(s.echarts,s.defaults)),this._error=void 0}catch(s){this._error=s.message}this._config=e,this.knownOptions=JSON.stringify(e.echarts??{}),this.dispatchEvent(new CustomEvent("config-changed",{detail:{config:e},bubbles:!0,composed:!0}))}static{this.styles=Ce`
    .chart[hidden] {
      display: none;
    }
    .chart {
      display: block;
    }
    .label {
      margin: 16px 0 4px;
      color: var(--secondary-text-color);
    }
    .error {
      color: var(--error-color, #db4437);
    }
    /* Right where the editor opens: the message also stays below the YAML field it often comes from. */
    .error-top {
      margin: 0 0 8px;
    }
    .error-top[hidden],
    .warning[hidden] {
      display: none;
    }
    .warning {
      color: var(--warning-color, #ffa600);
      margin: 4px 0 0;
    }
    .item {
      display: flex;
      align-items: flex-start;
      gap: 4px;
    }
    .item > .row {
      flex: 1;
      min-width: 0;
    }
    /* Like the handles of HA's own sortable lists. */
    .handle {
      cursor: move;
      padding: 12px 4px 0 0;
      color: var(--secondary-text-color);
      user-select: none;
      touch-action: none;
      border-radius: 4px;
    }
    .handle:focus-visible {
      outline: 2px solid var(--primary-color);
    }
    .kind {
      display: block;
      margin-bottom: 8px;
    }
    .options {
      display: block;
      margin-top: 16px;
    }
    .row {
      display: flex;
      align-items: flex-start;
      gap: 4px;
      margin-bottom: 8px;
    }
    ha-expansion-panel.row {
      display: block;
    }
    .body {
      padding-top: 8px;
    }
    .body ha-form {
      display: block;
      min-width: 0;
    }
    .row .note {
      flex: 1;
    }
    .dot {
      width: 12px;
      height: 12px;
      border-radius: 50%;
      margin-inline-end: 8px;
    }
    .note {
      padding: 12px 0;
      color: var(--secondary-text-color);
    }
    /* Under the fields, on the side of the color field: a text button says what it resets. */
    .row-actions {
      display: flex;
      justify-content: flex-end;
    }
    .paste-actions {
      margin-top: -4px;
    }
    .paste-dialog {
      width: min(640px, calc(100vw - 32px));
      max-height: calc(100vh - 32px);
      box-sizing: border-box;
      padding: 24px;
      border: none;
      border-radius: var(--ha-dialog-border-radius, 24px);
      background: var(--mdc-theme-surface, var(--card-background-color, #fff));
      color: var(--primary-text-color);
      box-shadow: var(--ha-card-box-shadow, 0 8px 32px rgba(0, 0, 0, 0.3));
    }
    .paste-dialog::backdrop {
      background: rgba(0, 0, 0, 0.32);
    }
    .paste-dialog h2 {
      margin: 0 0 8px;
      font-size: 22px;
      font-weight: 400;
    }
    .paste-intro {
      margin: 0 0 16px;
      color: var(--secondary-text-color);
    }
    .paste-buttons {
      display: flex;
      gap: 8px;
      margin-top: 16px;
    }
    .paste-spacer {
      flex: 1;
    }
    .text-button:disabled {
      opacity: 0.38;
      cursor: default;
    }
    .filled-button {
      border: none;
      border-radius: 20px;
      padding: 8px 20px;
      font: inherit;
      font-size: 14px;
      font-weight: 500;
      background: var(--primary-color);
      color: var(--text-primary-color, #fff);
      cursor: pointer;
    }
    .filled-button:disabled {
      opacity: 0.38;
      cursor: default;
    }
    .filled-button:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
    .paste-dialog textarea {
      box-sizing: border-box;
      width: 100%;
      font-family: var(--code-font-family, monospace);
      font-size: 13px;
      padding: 8px;
      border: 1px solid var(--divider-color);
      border-radius: 4px;
      background: var(--card-background-color, transparent);
      color: var(--primary-text-color);
      resize: vertical;
    }
    .paste-error[hidden] {
      display: none;
    }
    .reset-color,
    .text-button {
      background: none;
      border: none;
      border-radius: 4px;
      padding: 6px 8px;
      font: inherit;
      font-size: 14px;
      font-weight: 500;
      color: var(--primary-color);
      cursor: pointer;
    }
    .reset-color:hover,
    .reset-color:focus-visible,
    .text-button:hover,
    .text-button:focus-visible {
      background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.08);
      outline: none;
    }
    .add {
      display: block;
      margin-bottom: 8px;
    }
  `}}customElements.get(`${X}-editor`)||customElements.define(`${X}-editor`,be);export{be as HassEChartsNativeCardEditor,ue as applyDataValues,Y as dataValues,le as gaugeScale,C as hexToRgb,V as keyOf,R as labelOf,H as refreshValue,z as rgbToHex,g as seriesKind,M as spanValue,ce as toTimeSeries,ae as toValueChart,L as withKind,B as withoutAxes};
