import{C,S,_ as n,a as r,b as i,c as a,d as o,f as s,g as c,h,i as _,l,m,o as f,p,s as d,t as e,u,v,x,y}from"./hass-echarts-native-card-core-BhuLmF3i.js";var ee={object:`expected an object ({ … })`,unexpected:`unexpected "{c}"`,function:`functions are not taken over; write them in YAML as EVAL: (see the wiki page EVAL)`,code:`"{word}" is code, not a value`,end:`the text ends too early`,unclosed:`a text is not closed`,expected:`expected {a} or {b}`,name:`expected a name`,colon:`expected ":" after {key}`},b=class extends Error{constructor(e,t={},n){let r=ee[e].replace(/\{(\w+)\}/g,(e,n)=>t[n]??``);super(n===void 0?r:`${r} (line ${n})`),this.reason=e,this.vars=t,this.line=n}};function te(e){let t=e.trim().replace(/^(?:(?:var|let|const)\s+)?option\s*=\s*/,``).replace(/;\s*$/,``),n;try{n=JSON.parse(t)}catch{n=new ne(t).document()}if(!n||typeof n!=`object`||Array.isArray(n))throw new b(`object`);return n}var ne=class{constructor(e){this.s=e,this.i=0}document(){let e=this.value();return this.space(),this.i<this.s.length&&this.fail(`unexpected`,{c:this.s[this.i]}),e}fail(e,t={}){throw new b(e,t,this.s.slice(0,this.i).split(`
`).length)}space(){for(;;){let e=this.s.slice(this.i),t=/^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(e);if(!t)return;this.i+=t[0].length}}value(){this.space();let e=this.s[this.i];if(e===`{`)return this.object();if(e===`[`)return this.array();if(e===`"`||e===`'`||e==="`")return this.string();let t=/^[-+]?(?:0x[0-9a-f]+|(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/i.exec(this.s.slice(this.i));if(t)return this.i+=t[0].length,Number(t[0]);let n=this.word();if(n===`true`)return!0;if(n===`false`)return!1;if(n===`null`||n===`undefined`)return null;(n===`function`||this.s.slice(this.i).trimStart().startsWith(`=>`))&&this.fail(`function`),n&&this.fail(`code`,{word:n}),e===void 0&&this.fail(`end`),this.fail(`unexpected`,{c:e})}word(){let e=/^[A-Za-z_$][\w$.]*/.exec(this.s.slice(this.i));return e?(this.i+=e[0].length,e[0]):``}string(){let e=this.s[this.i++],t=``;for(;this.i<this.s.length&&this.s[this.i]!==e;){let e=this.s[this.i++];if(e!==`\\`){t+=e;continue}let n=this.s[this.i++];n===`u`?(t+=String.fromCharCode(parseInt(this.s.slice(this.i,this.i+4),16)),this.i+=4):t+={n:`
`,t:`	`,r:`\r`,b:`\b`,f:`\f`,v:`\v`,0:`\0`}[n]??n}return this.s[this.i]!==e&&this.fail(`unclosed`),this.i++,t}array(){this.i++;let e=[];for(;;){if(this.space(),this.s[this.i]===`]`)return this.i++,e;e.push(this.value()),this.space(),this.s[this.i]===`,`?this.i++:this.s[this.i]!==`]`&&this.fail(`expected`,{a:`","`,b:`"]"`})}}object(){this.i++;let e={};for(;;){if(this.space(),this.s[this.i]===`}`)return this.i++,e;let t=this.s[this.i],n=t===`"`||t===`'`?this.string():this.word()||this.number();n||this.fail(`name`),this.space(),this.s[this.i]!==`:`&&this.fail(`colon`,{key:n}),this.i++,e[n]=this.value(),this.space(),this.s[this.i]===`,`?this.i++:this.s[this.i]!==`}`&&this.fail(`expected`,{a:`","`,b:`"}"`})}}number(){let e=/^\d+/.exec(this.s.slice(this.i));return e?(this.i+=e[0].length,e[0]):``}},$=[`line`,`area`,`step`,`smooth`,`bar`,`scatter`,`custom`,`boxplot`,`candlestick`,`heatmap`],re=[`line`,`area`,`step`,`smooth`,`bar`,`scatter`],g=[`line`,`area`,`step`,`smooth`,`bar`],w=`total`,T=[`pie`,`donut`,`gauge`,`funnel`],ie={boxplot:`box`,candlestick:`ohlc`,custom:`range`},ae={boxplot:`1d`,candlestick:`1d`,custom:`1h`},oe=[`#5070dd`,`#b6d634`,`#505372`,`#ff994d`,`#0ca8df`,`#ffd10a`,`#fb628b`,`#785db0`,`#3fbe95`],E=[`40%`,`70%`],D=[`scatter`,`effectScatter`,`line`],se=[`line`,`area`,`step`,`smooth`,`scatter`],ce=[`1h`,`6h`,`24h`,`7d`,`30d`,`start:day`,`start:week`,`start:month`],O=`yaml`,le=[`live`,`manual`,`1m`,`5m`,`15m`,`1h`],ue=[`span`,`refresh`,`time_zone`,`height`,`tap_action`,`hold_action`],k=(e,t)=>{let n=`type.${t}`;return v(n)?y(e,n):t};function A(e){let t=e.type??`line`;return t===`line`?e.step?`step`:e.smooth?`smooth`:e.areaStyle?`area`:`line`:t===`pie`&&Array.isArray(e.radius)&&![`0`,`0%`].includes(String(e.radius[0]))?`donut`:t}function j(e,t){let n={area:`line`,step:`line`,smooth:`line`}[t]??t,r={...e,type:n};for(let[e,n]of[[`area`,`areaStyle`],[`step`,`step`],[`smooth`,`smooth`]])t!==e&&delete r[n];if(g.includes(t)||delete r.stack,a(r.data)){let e={...r.data};n!==`heatmap`&&delete e.pivot,D.includes(n)||delete e.x,r.data=e}t===`area`&&(r.areaStyle??={}),t===`step`&&(r.step??=`end`),t===`smooth`&&(r.smooth??=!0);let i=r.data;if(a(i)){let e=i.group?.func;if(ie[t])r.data={...i,group:{...i.group??{},every:i.group?.every??ae[t],func:ie[t]}};else if(t===`heatmap`){let t=e&&e!==`raw`&&!L.includes(e);r.data={...i,pivot:i.pivot??`day`,group:{every:i.pivot?i.group?.every??`1h`:`1h`,func:t?e:`avg`}}}else e&&L.includes(e)&&(r.data={...i,group:{every:i.group.every,func:`avg`}})}return r}function M(e,t,n){let r={...e,type:t===`donut`?`pie`:t,data:n},i=Array.isArray(r.radius)?r.radius[1]:r.radius;return t===`donut`&&A(r)!==`donut`?r.radius=i===void 0?E:[E[0],i]:t===`pie`&&Array.isArray(r.radius)&&(JSON.stringify(r.radius)===JSON.stringify(E)||i===void 0?delete r.radius:r.radius=i),t!==`pie`&&t!==`donut`&&delete r.radius,t!==`gauge`&&(delete r.min,delete r.max),r}function de(e){if(delete e.xAxis,delete e.yAxis,delete e.dataZoom,delete e.visualMap,e.tooltip?.trigger===`axis`){let{trigger:t,...n}=e.tooltip;Object.keys(n).length?e.tooltip=n:delete e.tooltip}}function et(e){let t=10**Math.floor(Math.log10(e));return[1,2,2.5,5,10].map(e=>e*t).find(t=>t>=e)}function N(e,t,n,r=!0){let i=[...t,...r?T:[]];n&&!i.includes(n)&&i.push(n);let a=y(e,`type.whole_chart`);return i.map(t=>({value:t,label:T.includes(t)?`${k(e,t)} (${a})`:k(e,t)}))}var tt=`M19,4H15.5L14.5,3H9.5L8.5,4H5V6H19M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19Z`,nt=`M21,11H3V9H21V11M21,13H3V15H21V13Z`;async function rt(){try{await(await(await window.loadCardHelpers?.())?.createCardElement?.({type:`entities`,entities:[]}))?.constructor?.getConfigElement?.()}catch{}}var it=`M13,20H11V8L5.5,13.5L4.08,12.08L12,4.16L19.92,12.08L18.5,13.5L13,8V20Z`,at=`M11,4H13V16L18.5,10.5L19.92,11.92L12,19.84L4.08,11.92L5.5,10.5L11,16V4Z`;function ot(e,t,n=[],r=!1){let i={name:`entity`,selector:{entity:{multiple:!0}}},a={name:`name`,selector:{text:{}},...r?{disabled:!0}:{}},o={name:`color`,selector:{color_rgb:{}}};return[i,{type:`grid`,name:``,column_min_width:`120px`,schema:[a,...e?[{name:`type`,selector:{select:{mode:`dropdown`,options:e}}}]:[],o]},...t?[{name:`stack`,selector:{boolean:{}}}]:[],...n]}var st=[{name:`entity`,selector:{entity:{}}}],P={entity:`series.entity`,name:`series.name`,type:`series.type`,color:`series.color`,stack:`series.stack`,value:`series.value`,reduce:`data.reduce`,more:`data.more`,attribute:`data.attribute`,combine:`data.combine`,source:`data.source`,period:`data.period`,stat:`data.stat`,group_every:`data.group_every`,group_func:`data.group_func`,offset:`data.offset`,fill:`data.fill`},F={group_every:`data.group_every.helper`,offset:`data.offset.helper`,stack:`series.stack.helper`},ct=[`last`,`avg`,`min`,`max`,`sum`],lt=[`auto`,`history`,`statistics`],I=[``,`raw`,`5m`,`15m`,`1h`,`1d`,`1w`,`1mo`],L=[`box`,`ohlc`,`range`],ut=[`avg`,`min`,`max`,`sum`,`first`,`last`,`median`,`delta`,`increase`,`diff`],dt=[``,`-1h`,`-1d`,`-1w`],en=[`null`,`last`,`zero`];function tn(e,t){if(!(t instanceof b))return String(t?.message??t);let n=y(e,`paste.${t.reason}`,t.vars);return t.line===void 0?n:y(e,`paste.line`,{error:n,n:t.line})}var R=e=>{try{return(typeof e==`string`||typeof e==`number`)&&n(e)===0}catch{return!1}},z=e=>typeof e==`number`&&Number.isFinite(e)?c(e):String(e);function B(e,t,n={}){let r={...n,...e},i={attribute:r.attribute??``,fill:r.fill===void 0?p(m(r.source,r.attribute)):String(r.fill)};return Array.isArray(r.ha_entity)&&(i.combine=r.combine??`sum`),t||(i.reduce=r.reduce??`last`),(t||i.reduce!==`last`)&&(i.source=r.attribute!==void 0&&r.source!==`state`&&r.source!==`service`?`history`:r.source??`auto`,i.period=r.period??`hour`,i.stat=r.stat??``),t&&(i.group_every=r.group?.every===void 0?r.group?.func===`raw`?`raw`:``:z(r.group.every),i.group_func=r.group?.func??`avg`,i.offset=r.offset===void 0||R(r.offset)?``:z(r.offset),r.pivot!==void 0&&(i.pivot=r.pivot)),i}function nn(e,t,n,r={}){let i={...e},a=e=>e in n&&n[e]!==t[e],o=(e,t,n)=>{let a=r[e]!==void 0&&r[e]!==t;t==null||n.includes(t)&&!(a&&t!==``)?delete i[e]:i[e]=t};if(a(`attribute`)&&o(`attribute`,n.attribute,[``,null]),a(`combine`)&&o(`combine`,n.combine,[`sum`,``]),a(`reduce`)&&(o(`reduce`,n.reduce,[`last`,``]),n.reduce===`last`))for(let e of[`source`,`period`,`stat`])delete i[e];if(a(`source`)&&(o(`source`,n.source,[`auto`,``]),n.source===`history`?(delete i.period,delete i.stat):n.source!==`statistics`&&(i.stat===`change`||i.stat===`sum`)&&delete i.stat),a(`fill`)){let e={...r,...i};o(`fill`,n.fill,[p(m(e.source,e.attribute)),``])}if(a(`period`)&&o(`period`,n.period,[`hour`,``]),a(`stat`)&&o(`stat`,n.stat,[``]),a(`offset`)&&(!n.offset&&r.offset!==void 0&&!R(r.offset)?i.offset=`0s`:o(`offset`,n.offset,[``,null])),a(`group_every`)||a(`group_func`)){let e=n.group_every?String(n.group_every):``,r=n.group_func||`avg`;if(U(t)&&(e===``||e===`raw`))return i;e===`raw`?i.group={func:`raw`}:e?i.group={every:e,func:r===`raw`?`avg`:r}:delete i.group}return i}var V=(e,t,n)=>v(t)?y(e,t):n;function rn(e,t,n,r={}){let i=(e,t,n,r=!1)=>({select:{mode:`dropdown`,...r?{custom_value:!0}:{},options:function(e,t,n){let r=[...e];return typeof t==`string`&&t!==``&&!r.includes(t)&&r.push(t),r.map(e=>({value:e,label:n(e)}))}(e,t,n)}}),a=[],c=[{name:`attribute`,selector:n?{attribute:{entity_id:n}}:{text:{}}}];if(`combine`in t&&a.push({name:`combine`,selector:i([...u],t.combine,t=>V(e,`combine.${t}`,t))}),`reduce`in t&&a.push({name:`reduce`,selector:i(ct,t.reduce,t=>V(e,`reduce.${t}`,t))}),`source`in t){let n=t.attribute?[`history`]:lt;if(a.push({name:`source`,selector:i(n,t.source,t=>V(e,`source.${t}`,t))}),t.source===`statistics`||t.source===`auto`){let n={type:`grid`,name:``,schema:[{name:`period`,selector:i([...o],t.period,t=>V(e,`period.${t}`,t))},{name:`stat`,selector:i(r.stat===void 0?[``,...s]:[...s],t.stat,t=>V(e,`stat.${t||`auto`}`,t))}]};t.source===`statistics`?a.push(n):c.push(n)}}if(`group_every`in t){let n=W(e,t,r),o=e=>({select:{mode:`dropdown`,custom_value:!0,options:J(e)}}),s=[{name:`group_every`,selector:o(n.group_every)}];t.group_every&&t.group_every!==`raw`&&!H(t)&&s.push({name:`group_func`,selector:i(ut,t.group_func,t=>V(e,`func.${t}`,t))}),a.push({type:`grid`,name:``,schema:s}),c.push({name:`offset`,selector:o(n.offset)})}return c.push({name:`fill`,selector:i(en,t.fill,t=>V(e,`fill.${t}`,t))}),[...a,{name:`more`,type:`expandable`,flatten:!0,schema:c}]}var H=e=>L.includes(String(e.group_func))&&e.group_every!==``,U=e=>H(e)||e.pivot!==void 0&&e.group_every!==``&&e.group_every!==`raw`;function W(e,t,n={}){let r=(e,t)=>typeof t==`string`&&t!==``&&!e.includes(t)?[...e,t]:e;return{group_every:r(U(t)?I.filter(e=>e!==``&&e!==`raw`):n.group===void 0?I:I.filter(e=>e!==``),t.group_every).map(t=>({key:t,label:t===`raw`?y(e,`func.raw`):t?y(e,`group.every`,{d:t}):y(e,`group.none`)})),offset:r(dt,t.offset).map(t=>({key:t,label:t?V(e,`offset.${t}`,t):y(e,`offset.none`)}))}}function an(e,t,n={}){if(!(`group_every`in t))return t;let r=W(e,t,n);return{...t,group_every:Y(r.group_every,String(t.group_every)),offset:Y(r.offset,String(t.offset))}}function on(e,t,n,r={}){if(!(`group_every`in t))return n;let i=W(e,t,r),a={...n};return`group_every`in n&&(a.group_every=X(i.group_every,n.group_every??``)),`offset`in n&&(a.offset=X(i.offset,n.offset??``)),a}function G(e){if(typeof e!=`string`)return;let t=/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(e.trim())??/^#([0-9a-f]{6})$/i.exec(function(e){let t=document.createElement(`canvas`).getContext?.(`2d`);if(!t)return;t.fillStyle=`#010203`,t.fillStyle=e;let n=String(t.fillStyle);return n!==`#010203`&&n.startsWith(`#`)?n:void 0}(e.trim())??``);if(!t)return;let n=t[1].length===3?[...t[1]].map(e=>e+e).join(``):t[1];return[0,2,4].map(e=>parseInt(n.slice(e,e+2),16))}var K=e=>`#`+e.map(e=>Math.round(e).toString(16).padStart(2,`0`)).join(``);function q(e){if(e===void 0)return`24h`;if(typeof e==`number`&&Number.isFinite(e))return c(e);if(typeof e==`string`)return e;if(e&&typeof e==`object`){let t=Object.keys(e),n=e.start;return t.length===1&&typeof n==`string`?`start:${n}`:O}}var J=e=>e.map(({label:e})=>({value:e,label:e})),Y=(e,t)=>t===void 0?void 0:e.find(e=>e.key===t)?.label??t,X=(e,t)=>{if(typeof t!=`string`)return t;let n=e.find(e=>e.label===t);if(n)return n.key;for(let n of e){let e=n.label.indexOf(n.key);if(!n.key||e<0)continue;let r=n.label.slice(0,e),i=n.label.slice(e+n.key.length);if((r||i)&&t.startsWith(r)&&t.endsWith(i)&&t.length>r.length+i.length)return t.slice(r.length,t.length-i.length).trim()}return t};function sn(e,t){let n=t=>{if(t===O)return y(e,`span.yaml`);if(t.startsWith(`start:`)){let n=t.slice(6);return v(`span.start.${n}`)?y(e,`span.start.${n}`):t}return y(e,`span.last`,{d:t})},r=[...ce];return t!==void 0&&!r.includes(t)&&r.push(t),r.map(e=>({key:e,label:n(e)}))}function Z(e){return e===void 0?`live`:typeof e==`number`&&Number.isFinite(e)?c(e):String(e)}function cn(e,t){let n=[...le];return n.includes(t)||n.push(t),n.map(t=>({key:t,label:t===`live`?y(e,`refresh.live`):t===`manual`?y(e,`refresh.manual`):y(e,`refresh.every`,{d:t})}))}var ln={span:`option.span`,refresh:`option.refresh`,time_zone:`option.time_zone`,height:`option.height`,more:`option.more`,tap_action:`option.tap_action`,hold_action:`option.hold_action`},Q={span:`option.span.helper`,refresh:`option.refresh.helper`,height:`option.height.helper`},t=class extends i{constructor(...e){super(...e),this.open=new Set,this.addData={}}static{this.properties={hass:{attribute:!1},_config:{state:!0},_error:{state:!0},_yamlInvalid:{state:!0},_paste:{state:!0},_pasteError:{state:!0}}}get sortable(){return customElements.get(`ha-sortable`)!==void 0}connectedCallback(){super.connectedCallback(),this.sortable||(rt(),customElements.whenDefined(`ha-sortable`).then(()=>this.requestUpdate()))}get series(){let e=this._config.echarts?.series;return Array.isArray(e)?e:e&&typeof e==`object`?[e]:[]}get items(){return this.series.length>0&&r.includes(l(this.series[0]))}get commonKind(){let e=new Set(this.series.filter(e=>e&&typeof e==`object`).map(A)),[t]=e;return e.size===1&&$.includes(t)&&t!==`heatmap`?t:`line`}get sharedStack(){let e=new Set(this.series.filter(e=>e&&typeof e==`object`&&e.stack!==void 0).map(e=>e.stack)),[t]=e;return e.size===1?t:void 0}get titleText(){let e=this._config.echarts?.title;if(Array.isArray(e))return;let t=e?.text;return t===void 0?``:typeof t==`string`&&!t.startsWith(`EVAL:`)?t:void 0}chartChanged(e){e.stopPropagation();let t=e.detail.value??{},n={...this._config.echarts??{}};if(this.titleText!==void 0&&(t.title??``)!==this.titleText){let{text:e,...r}=n.title??{};t.title&&(r.text=t.title),Object.keys(r).length?n.title=r:delete n.title}JSON.stringify(n)!==JSON.stringify(this._config.echarts??{})&&this.setOptions(n)}get itemList(){let e=this.series[0]?.data;return Array.isArray(e)?e:e&&typeof e==`object`?[e]:[]}get rows(){if(this.items){let e=this.itemList;return(Array.isArray(e)?e:[]).map((e,t)=>({index:t,ref:a(e)?e:a(e?.value)?e.value:void 0,entry:e&&typeof e==`object`?e:{},raw:e}))}return this.series.map((e,t)=>{let n=e&&typeof e==`object`?e:{};return{index:t,ref:a(n.data)?n.data:void 0,entry:n}})}setConfig(e){let t=this._config?this.rows.length:void 0;this._config=e;let n=e.echarts??{},r=JSON.stringify(n);if(this.initialOptions===void 0)this.initialOptions=n;else if(r!==this.knownOptions){let e=this.renderRoot?.querySelector(`ha-yaml-editor`);e?.setValue?e.setValue(n):this.initialOptions=n,this._yamlInvalid=!1,t!==this.rows.length&&(this.open=new Set)}this.knownOptions=r}get spanChoices(){return sn(this.hass,q(this._config.span))}get refreshChoices(){return cn(this.hass,Z(this._config.refresh))}get formData(){let e=this._config;return{span:Y(this.spanChoices,q(e.span)),refresh:Y(this.refreshChoices,Z(e.refresh)),time_zone:e.time_zone??`auto`,height:e.height,tap_action:e.tap_action,hold_action:e.hold_action}}render(){if(!this.hass||!this._config)return x;let e=this.titleText===void 0?[]:[{name:`title`,selector:{text:{}}}];return S`
      <p class="error error-top" role="alert" ?hidden=${!this._error}>${this._error??``}</p>
      <ha-form
        class="chart"
        ?hidden=${!e.length}
        .hass=${this.hass}
        .data=${{title:this.titleText??``}}
        .schema=${e}
        .computeLabel=${()=>y(this.hass,`editor.title`)}
        @value-changed=${this.chartChanged}
      ></ha-form>
      <ha-form
        class="options"
        .hass=${this.hass}
        .data=${this.formData}
        .schema=${function(e,t){let n=t.time_zone,r=[...[`auto`,`local`,`server`].map(t=>({value:t,label:y(e,`time_zone.${t}`)}))];return n&&![`auto`,`local`,`server`].includes(n)&&r.push({value:n,label:n}),[{name:`span`,selector:{select:{mode:`dropdown`,custom_value:!0,options:J(sn(e,q(t.span)))}}},{name:`more`,type:`expandable`,flatten:!0,schema:[{name:`refresh`,selector:{select:{mode:`dropdown`,custom_value:!0,options:J(cn(e,Z(t.refresh)))}}},{name:`time_zone`,selector:{select:{mode:`dropdown`,options:r}}},{name:`height`,selector:{number:{min:50,step:10,mode:`box`,unit_of_measurement:`px`}}},{name:`tap_action`,selector:{ui_action:{default_action:`more-info`}}},{name:`hold_action`,selector:{ui_action:{default_action:`more-info`}}}]}]}(this.hass,this._config)}
        .computeLabel=${e=>ln[e.name]?y(this.hass,ln[e.name]):e.name}
        .computeHelper=${e=>Q[e.name]?y(this.hass,Q[e.name]):void 0}
        @value-changed=${this.formChanged}
      ></ha-form>
      <div class="series">
        <p class="label">${y(this.hass,this.items?`series.title_items`:`series.title`)}</p>
        ${this.items?S`<ha-form
              class="kind"
              .hass=${this.hass}
              .data=${{type:A(this.series[0])}}
              .schema=${function(e){return[{name:`type`,selector:{select:{mode:`dropdown`,options:e}}}]}(N(this.hass,$,A(this.series[0])))}
              .computeLabel=${()=>y(this.hass,`series.type`)}
              @value-changed=${this.chartKindChanged}
            ></ha-form>`:x}
        ${this.renderRows()}
        <ha-form
          class="add"
          .hass=${this.hass}
          .data=${this.addData}
          .schema=${st}
          .computeLabel=${()=>y(this.hass,this.items?`series.add_item`:`series.add`)}
          @value-changed=${this.addPicked}
        ></ha-form>
      </div>
      <p class="label">
        ${y(this.hass,`echarts.title`)}
        (<a href="https://echarts.apache.org/handbook/en/get-started/" target="_blank" rel="noreferrer">${y(this.hass,`echarts.guide`)}</a>,
        <a href="https://echarts.apache.org/en/option.html" target="_blank" rel="noreferrer">${y(this.hass,`echarts.docs`)}</a>).
        ${y(this.hass,`echarts.hint`)}
      </p>
      <div class="paste-area">${this.renderPaste()}</div>
      <ha-yaml-editor .hass=${this.hass} .defaultValue=${this.initialOptions} @value-changed=${this.optionsChanged}></ha-yaml-editor>
      <p class="warning yaml-invalid" ?hidden=${!this._yamlInvalid}>${y(this.hass,`echarts.invalid`)}</p>
      ${this._error?S`<p class="error">${this._error}</p>`:x}
    `}renderPaste(){return S`<div class="row-actions paste-actions">
        <button type="button" class="text-button paste-json" aria-haspopup="dialog" @click=${this.openPaste}>${y(this.hass,`echarts.paste`)}</button>
      </div>
      <dialog class="paste-dialog" aria-labelledby="paste-title" @close=${this.pasteClosed}>
        <h2 id="paste-title">${y(this.hass,`echarts.paste_title`)}</h2>
        <p class="paste-intro">${y(this.hass,`echarts.paste_intro`)}</p>
        <textarea
          rows="12"
          spellcheck="false"
          .value=${this._paste??``}
          placeholder=${y(this.hass,`echarts.paste_placeholder`)}
          aria-label=${y(this.hass,`echarts.paste_title`)}
          @input=${e=>this._paste=e.target.value}
          @keydown=${e=>{e.key===`Enter`&&(e.ctrlKey||e.metaKey)&&this.applyPaste(this._paste??``,`merge`)}}
        ></textarea>
        <p class="error paste-error" role="alert" ?hidden=${!this._pasteError}>${this._pasteError??``}</p>
        <div class="paste-buttons">
          <button type="button" class="text-button paste-cancel" @click=${this.closePaste}>${y(this.hass,`echarts.paste_cancel`)}</button>
          <span class="paste-spacer"></span>
          <button type="button" class="text-button paste-replace" ?disabled=${!this._paste?.trim()} @click=${()=>this.applyPaste(this._paste??``,`replace`)}>
            ${y(this.hass,`echarts.paste_replace`)}
          </button>
          <button type="button" class="filled-button paste-merge" ?disabled=${!this._paste?.trim()} @click=${()=>this.applyPaste(this._paste??``,`merge`)}>
            ${y(this.hass,`echarts.paste_merge`)}
          </button>
        </div>
      </dialog>`}async openPaste(){this._paste=``,this._pasteError=void 0,await this.updateComplete;let e=this.renderRoot.querySelector(`dialog.paste-dialog`);e&&(e.open||e.showModal?.(),e.querySelector(`textarea`)?.focus())}closePaste(){this.renderRoot.querySelector(`dialog.paste-dialog`)?.close?.(),this.pasteClosed()}pasteClosed(){this._paste=void 0,this._pasteError=void 0}applyPaste(e,t){let n;try{n=te(e)}catch(e){this._pasteError=y(this.hass,`echarts.paste_error`,{error:tn(this.hass,e)});return}this.closePaste();let r=n.echarts,{type:i,...a}=r&&typeof r==`object`&&!Array.isArray(r)?n:{echarts:n},o=t===`merge`?_(this._config,a):{...this._config,...a};(`series`in a.echarts||t===`replace`)&&(this.open=new Set),this.renderRoot.querySelector(`ha-yaml-editor`)?.setValue?.(o.echarts),this._yamlInvalid=!1,this.emit(o)}renderRows(){let e=this.rows,t=this.sortable&&e.length>1,n=this.items?this.series.slice(1).map((e,t)=>S`<p class="note">${y(this.hass,`series.hidden`,{n:t+2,type:k(this.hass,e&&typeof e==`object`?A(e):`?`)})}</p>`):[],r=S`<div class="rows">
      ${e.map(e=>S`<div class="item">
            ${t?S`<div
                  class="handle"
                  role="button"
                  tabindex="0"
                  title=${y(this.hass,`series.drag`)}
                  aria-label=${y(this.hass,`series.drag`)}
                  @keydown=${t=>this.handleKey(e.index,t)}
                >
                  <ha-svg-icon .path=${nt}></ha-svg-icon>
                </div>`:x}
            ${this.renderRow(e)}
          </div>`)}
    </div>
    <div class="hidden-series">${n}</div>`;return t?S`<ha-sortable handle-selector=".handle" draggable-selector=".item" @item-moved=${this.rowMoved}>${r}</ha-sortable>`:r}async handleKey(e,t){let n=t.key===`ArrowUp`?-1:+(t.key===`ArrowDown`);if(!n)return;t.preventDefault();let r=e+n;r<0||r>=this.rows.length||(this.moveRow(e,n),await this.updateComplete,this.renderRoot.querySelectorAll(`.rows > .item > .handle`)[r]?.focus())}rowMoved(e){e.stopPropagation(),this.moveRow(e.detail.oldIndex,e.detail.newIndex-e.detail.oldIndex)}chartKindChanged(e){e.stopPropagation();let t=e.detail.value.type,n=this.rows[0];t&&(n||this.items)&&this.changeKind(n,t)}renderRow(e){if(!e.ref)return this.renderCustomRow(e);let t=e.entry.itemStyle?.color,n=G(t),r=typeof t==`string`?t:JSON.stringify(t),i=t!==void 0&&!n?y(this.hass,`series.color_other`,{value:r.length>40?`${r.slice(0,39)}…`:r}):void 0,a=A(e.entry),o=typeof e.entry.name==`string`?e.entry.name:``,s=e.entry.name!==null&&typeof e.entry.name==`object`,c=B(e.ref,!this.items,this._config.defaults??{}),h=Array.isArray(e.ref.ha_entity)?e.ref.ha_entity:[e.ref.ha_entity],_=!this.items&&g.includes(a),l={entity:h,name:o,...this.items?{}:{type:a},..._?{stack:e.entry.stack!==void 0}:{},...n?{color:n}:{},...an(this.hass,c,this._config.defaults??{})},m=e=>e===`color`?i:e===`entity`?y(this.hass,this.items?`value.entity.helper`:`series.entity.helper`):e===`name`&&s?y(this.hass,`span.yaml`):e===`source`&&c.attribute?y(this.hass,`data.source.attribute`):e===`group_every`&&c.group_func===`range`&&H(c)?y(this.hass,`data.group_every.range_helper`):e===`group_every`&&H(c)?y(this.hass,`data.group_every.shape_helper`):e===`group_every`&&c.pivot?y(this.hass,`data.group_every.pivot_helper`):F[e]?y(this.hass,F[e]):void 0,f=e.entry.stack!==void 0&&e.entry.stack!==w?` (${String(e.entry.stack)})`:``,p=h[0],d=this.hass.states?.[p]?.attributes?.friendly_name,C=o||(typeof d==`string`&&h.length===1?d:h.join(`, `)),u=this.items?c.reduce!==`last`&&typeof c.reduce==`string`?V(this.hass,`reduce.${c.reduce}`,c.reduce):``:[k(this.hass,a),e.entry.stack===void 0?``:y(this.hass,`series.stacked`)+f].filter(Boolean).join(`, `),v=[C===h.join(`, `)?``:h.join(`, `),u].filter(Boolean).join(` · `);return S`<ha-expansion-panel
      class="row"
      outlined
      .expanded=${this.open.has(e.index)}
      .header=${C}
      .secondary=${v}
      @expanded-changed=${t=>this.toggled(e.index,t)}
    >
      <span slot="leading-icon" class="dot" style="background: ${this.rowColor(e,n)}"></span>
      <div slot="icons">${this.rowButtons(e.index)}</div>
      <div class="body">
        <ha-form
          .hass=${this.hass}
          .data=${l}
          .schema=${ot(this.items?void 0:N(this.hass,e.ref.x===void 0?$:se,a,e.ref.x===void 0),_,rn(this.hass,c,p,this._config.defaults??{}),s)}
          .computeLabel=${e=>P[e.name]?y(this.hass,P[e.name]):e.name}
          .computeHelper=${e=>m(e.name)}
          @value-changed=${t=>this.seriesChanged(e,t)}
        ></ha-form>
        ${n?S`<div class="row-actions"><button type="button" class="reset-color" @click=${()=>this.resetColor(e)}>${y(this.hass,`series.color_reset`)}</button></div>`:x}
      </div>
    </ha-expansion-panel>`}renderCustomRow(e){let t=e.entry,n=!this.items&&JSON.stringify(t).includes(`"ha_entity"`),r=this.items?void 0:A(t),i=G(t.itemStyle?.color),a=t.name!==null&&typeof t.name==`object`,o=typeof t.name==`string`?t.name:``,s=this.items?typeof e.raw==`number`?e.raw:typeof t.value==`number`?t.value:void 0:void 0,c=r===void 0||n?void 0:N(this.hass,re,r,!1),h=r!==void 0&&!n&&g.includes(r),_=[{type:`grid`,name:``,column_min_width:`120px`,schema:[{name:`name`,selector:{text:{}},...a?{disabled:!0}:{}},...c?[{name:`type`,selector:{select:{mode:`dropdown`,options:c}}}]:[],{name:`color`,selector:{color_rgb:{}}}]},...h?[{name:`stack`,selector:{boolean:{}}}]:[],...s===void 0?[]:[{name:`value`,selector:{number:{mode:`box`,step:`any`}}}]],l={name:o,...c?{type:r}:{},...h?{stack:t.stack!==void 0}:{},...i?{color:i}:{},...s===void 0?{}:{value:s}},m=n?y(this.hass,`series.custom_deep`):y(this.hass,`series.custom`),f=o||(n&&r?k(this.hass,r):m),p=t.stack!==void 0&&t.stack!==w?` (${String(t.stack)})`:``,d=r?[k(this.hass,r),t.stack===void 0?``:y(this.hass,`series.stacked`)+p].filter(Boolean).join(`, `):``,C=[f===m?``:m,d].filter(Boolean).join(` · `),u=s===void 0?y(this.hass,n?`series.custom_deep_note`:this.items?`value.custom_note`:`series.custom_note`):``;return S`<ha-expansion-panel
      class="row custom"
      outlined
      .expanded=${this.open.has(e.index)}
      .header=${f}
      .secondary=${C}
      @expanded-changed=${t=>this.toggled(e.index,t)}
    >
      <span slot="leading-icon" class="dot" style="background: ${this.rowColor(e,i)}"></span>
      <div slot="icons">${this.rowButtons(e.index)}</div>
      <div class="body">
        <ha-form
          .hass=${this.hass}
          .data=${l}
          .schema=${_}
          .computeLabel=${e=>P[e.name]?y(this.hass,P[e.name]):e.name}
          .computeHelper=${e=>e.name===`name`&&a?y(this.hass,`span.yaml`):e.name===`stack`?y(this.hass,`series.stack.helper`):void 0}
          @value-changed=${t=>this.customChanged(e,t)}
        ></ha-form>
        <p class="note custom-note" ?hidden=${!u}>${u}</p>
      </div>
    </ha-expansion-panel>`}customChanged(e,t){t.stopPropagation();let n=t.detail.value,r=e.entry,i=(r.name===null||typeof r.name!=`object`)&&`name`in n&&(n.name??``)!==(typeof r.name==`string`?r.name:``),a=n.color&&JSON.stringify(G(r.itemStyle?.color))===JSON.stringify(n.color.map(Math.round)),o=n.color&&!a?K(n.color):void 0,s=typeof e.raw==`number`?{value:e.raw}:{...r};i&&n.name?s.name=n.name:i&&delete s.name,o&&(s.itemStyle={...s.itemStyle??{},color:o}),this.items?(typeof n.value==`number`&&Number.isFinite(n.value)&&(s.value=n.value),this.setItem(e.index,Object.keys(s).length===1&&typeof s.value==`number`?s.value:s)):(n.type&&n.type!==A(r)&&(s=j(s,n.type)),`stack`in n&&!!n.stack!=(r.stack!==void 0)&&(n.stack?s.stack=this.sharedStack??w:delete s.stack),this.setRows(this.series.map((t,n)=>n===e.index?s:t)))}rowColor(e,t){if(t)return K(t);let n=e.entry.itemStyle?.color??e.entry.color;if(typeof n==`string`&&!n.startsWith(`EVAL:`))return n;let r=this._config.echarts?.color,i=Array.isArray(r)&&r.length&&r.every(e=>typeof e==`string`)?r:oe;return i[e.index%i.length]}toggled(e,t){t.target===t.currentTarget&&(t.stopPropagation(),t.detail?.expanded?this.open.add(e):this.open.delete(e))}rowButtons(e){let t=this.rows.length,n=(e,t,n,r,i=!1)=>S`<ha-icon-button
        class=${e}
        .label=${y(this.hass,t)}
        .path=${n}
        .disabled=${i}
        @click=${e=>{e.stopPropagation(),r()}}
        @keydown=${e=>{(e.key===`Enter`||e.key===` `)&&e.stopPropagation()}}
      ></ha-icon-button>`,r=t>1&&!this.sortable?[n(`up`,`series.up`,it,()=>this.moveRow(e,-1),e===0),n(`down`,`series.down`,at,()=>this.moveRow(e,1),e===t-1)]:[];return r.push(n(`remove`,this.items?`series.remove_item`:`series.remove`,tt,()=>this.removeRow(e))),r}moveRow(e,t){let n=this.items?[...this.itemList]:[...this.series],r=e+t;if(t===0||r<0||r>=n.length)return;n.splice(r,0,...n.splice(e,1));let i=n=>n===e?r:t>0&&n>e&&n<=r?n-1:t<0&&n>=r&&n<e?n+1:n;this.open=new Set([...this.open].map(i)),this.setRows(n)}seriesChanged(e,t){t.stopPropagation();let n=t.detail.value;if(!this.items&&n.type&&this.changeKind(e,n.type))return;let r=this._config.defaults??{},i=B(e.ref,!this.items,r),o=[n.entity??[]].flat().filter(e=>typeof e==`string`&&e!==``),s=o.length?o.length===1?o[0]:o:e.ref.ha_entity,c=nn({...e.ref,ha_entity:s},i,on(this.hass,i,n,r),r),h=typeof e.entry.name==`string`?e.entry.name:``,_=(e.entry.name===null||typeof e.entry.name!=`object`)&&`name`in n&&(n.name??``)!==h;Array.isArray(s)?c.combine===`diff`&&s.length!==2&&delete c.combine:delete c.combine;let l=e.entry.itemStyle?.color,m=n.color&&JSON.stringify(G(l))===JSON.stringify(n.color.map(Math.round)),f=n.color&&!m?K(n.color):void 0;if(this.items){let t=a(e.entry)?{value:c}:{...e.entry,value:c};_&&n.name?t.name=n.name:_&&delete t.name,f&&(t.itemStyle={...t.itemStyle??{},color:f}),this.setItem(e.index,t);return}let p={...e.entry,data:c};f&&(p.itemStyle={...p.itemStyle??{},color:f}),_&&n.name?p.name=n.name:_&&delete p.name;let d=A(e.entry);n.type&&n.type!==d&&(p=j(p,n.type));let C=n.type!==void 0&&n.type!==d&&(n.type===`heatmap`||d===`heatmap`);`stack`in n&&!!n.stack!=(e.entry.stack!==void 0)&&(n.stack?p.stack=this.sharedStack??w:delete p.stack);let u=this.series.map((t,n)=>n===e.index?p:t);if(C){let e={...this._config.echarts??{},series:u};de(e),this.setOptions(e)}else this.setRows(u)}changeKind(e,t){let n=T.includes(t),r;if(!this.items&&!n||t===(this.items?A(this.series[0]):A(e.entry)))return!1;r=this.items&&n?[M(this.series[0],t,this.itemList),...this.series.slice(1)]:this.items?function(e,t){let[n,...r]=e;return[...(Array.isArray(n?.data)?n.data:n?.data&&typeof n.data==`object`?[n.data]:[]).filter(e=>a(e)||a(e?.value)).map(e=>{let{reduce:n,...r}=a(e)?e:e.value,i={data:r};return!a(e)&&e?.name!==void 0&&(i.name=e.name),!a(e)&&e?.itemStyle?.color!==void 0&&(i.itemStyle={color:e.itemStyle.color}),j(i,t)}),...r]}(this.series,t):function(e,t){let n=e.filter(e=>a(e?.data)).map(e=>{let t={};e.name!==void 0&&(t.name=e.name),e.itemStyle?.color!==void 0&&(t.itemStyle={color:e.itemStyle.color});let{group:n,offset:r,pivot:i,x:a,...o}=e.data;return o.stat===`change`&&o.reduce===void 0&&(o.reduce=`sum`),Object.keys(t).length?{value:o,...t}:o}),r=e.filter(e=>!a(e?.data));return[M({},t,n),...r]}(this.series,t);let i={...this._config.echarts??{},series:r};if(this.items||de(i),t===`gauge`&&r[0].max===void 0&&r[0].min===void 0){let e=function(e){let t=e.filter(e=>e!==void 0);if(!t.length||t.every(e=>e.attributes?.unit_of_measurement===`%`))return{};let n=t.map(e=>Number(e.state)).filter(Number.isFinite),r=Math.max(0,...n)*1.5,i=Math.min(0,...n)*1.5,a={};return i<0&&(a.min=-et(-i)),(r>100||i===0&&r>0&&r<10)&&(a.max=et(r)),a}(r[0].data.map(e=>a(e)?e:e?.value).filter(a).filter(e=>(e.reduce??`last`)===`last`).flatMap(e=>{let t=e.attribute??this._config.defaults?.attribute,n=[e.ha_entity].flat().map(e=>{let n=this.hass?.states?.[e];return t===void 0||!n?n:{state:String(n.attributes?.[t]),attributes:{}}});if(!Array.isArray(e.ha_entity)||(e.combine??`sum`)!==`sum`)return n;let r=n.reduce((e,t)=>e+Number(t?.state),0);return Number.isFinite(r)?[{state:String(r),attributes:n[0]?.attributes}]:[]}));r[0]={...r[0],...e}}return this.setOptions(i),!0}resetColor(e){if(!G(e.entry.itemStyle?.color))return;let{color:t,...n}=e.entry.itemStyle,r={...e.entry,itemStyle:n};Object.keys(n).length||delete r.itemStyle,this.items?this.setItem(e.index,r):this.setRows(this.series.map((t,n)=>n===e.index?r:t))}setItem(e,t){let n=[...this.itemList];n[e]=t&&typeof t==`object`&&Object.keys(t).length===1&&a(t.value)?t.value:t,this.setRows(n)}addPicked(e){e.stopPropagation();let t=e.detail?.value?.entity;typeof t==`string`&&t&&(this.addData={},this.requestUpdate(),this.addRow(t))}addRow(e){let t={ha_entity:e};if(this.items){let e=this.itemList;this.open.add(e.length),this.setRows([...e,t]);return}this.open.add(this.series.length);let n=this.commonKind,r=this.series.find(e=>a(e?.data)&&e.data.x!==void 0)?.data.x,i=j({data:r===void 0?t:{...t,x:r}},r!==void 0&&!D.includes(n)?`scatter`:n),o=this.series.filter(e=>e&&typeof e==`object`&&g.includes(A(e))).every(e=>e.stack!==void 0)?this.sharedStack:void 0;o!==void 0&&g.includes(n)&&(i.stack=o),this.setRows([...this.series,i])}removeRow(e){let t=this.items?[...this.itemList]:[...this.series];t.splice(e,1),this.open=new Set([...this.open].filter(t=>t!==e).map(t=>t>e?t-1:t)),this.setRows(t)}setRows(e){let t=this.items?[{...this.series[0],data:e},...this.series.slice(1)]:e;this.setOptions({...this._config.echarts??{},series:t})}setOptions(e){this.renderRoot.querySelector(`ha-yaml-editor`)?.setValue?.(e),this._yamlInvalid=!1,this.emit({...this._config,echarts:e})}formChanged(e){e.stopPropagation();let t={...e.detail.value};t.span=X(this.spanChoices,t.span),t.refresh=X(this.refreshChoices,t.refresh);let n={...this._config};for(let e of ue){let r=t[e];if(e===`span`){if(r===O)continue;if(typeof r==`string`&&r.startsWith(`start:`)){n.span={start:r.slice(6)};continue}}r===void 0||r===``?delete n[e]:n[e]=r}n.span===`24h`&&delete n.span,n.refresh===`live`&&delete n.refresh,n.time_zone===`auto`&&delete n.time_zone,this.emit(n)}optionsChanged(e){e.stopPropagation(),this._yamlInvalid=e.detail.isValid===!1,this._yamlInvalid||this.emit({...this._config,echarts:e.detail.value??{}})}emit(e){try{let t=h(e);f(t.echarts,d(t.echarts,t.defaults)),this._error=void 0}catch(e){this._error=e.message}this._config=e,this.knownOptions=JSON.stringify(e.echarts??{}),this.dispatchEvent(new CustomEvent(`config-changed`,{detail:{config:e},bubbles:!0,composed:!0}))}static{this.styles=C`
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
  `}};customElements.get(`hass-echarts-native-card-editor`)||customElements.define(`${e}-editor`,t);