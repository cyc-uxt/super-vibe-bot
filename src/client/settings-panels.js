GC.define('settings-panels', function (require) {
  const React = require('react')
  const E = React.createElement
  const config = require('config')
  const i18n = require('i18n')
  const strings = {
    'zh-Hans': '全部展开|全部收起|输入停顿时间|最少输入字数|最近对话条数|每组候选上限|空输入框自动预测|恢复预测默认值|自适应|词条类型',
    'zh-Hant': '全部展開|全部收合|輸入停頓時間|最少輸入字數|最近對話筆數|每組候選上限|空白輸入框自動預測|還原預測預設值|自動調整|詞條類型',
    en: 'Expand all|Collapse all|Typing pause|Minimum characters|Recent messages|Suggestions per set|Predict in an empty composer|Reset prediction defaults|Adaptive|Entry types',
    de: 'Alle öffnen|Alle schließen|Tipp-Pause|Mindestzeichen|Letzte Nachrichten|Vorschläge pro Satz|Bei leerer Eingabe vorhersagen|Vorhersage zurücksetzen|Adaptiv|Eintragstypen',
    es: 'Expandir todo|Contraer todo|Pausa de escritura|Caracteres mínimos|Mensajes recientes|Sugerencias por grupo|Predecir con la entrada vacía|Restablecer predicción|Adaptativa|Tipos de entrada',
    fr: 'Tout ouvrir|Tout replier|Pause de saisie|Caractères minimum|Messages récents|Suggestions par groupe|Prédire si le champ est vide|Réinitialiser la prédiction|Adaptative|Types d’entrée',
    ko: '모두 펼치기|모두 접기|입력 대기 시간|최소 글자 수|최근 메시지 수|그룹별 제안 수|빈 입력창 자동 예측|예측 초기화|자동 조절|항목 유형',
    ja: 'すべて開く|すべて閉じる|入力待ち時間|最小入力文字数|直近のメッセージ数|候補の最大数|空欄で自動予測|予測設定をリセット|自動調整|項目の種類',
    tr: 'Tümünü aç|Tümünü kapat|Yazma duraklaması|En az karakter|Son iletiler|Grup başına öneri|Boşken tahmin et|Tahmin ayarlarını sıfırla|Uyarlanır|Girdi türleri',
    fa: 'باز کردن همه|بستن همه|مکث تایپ|حداقل نویسه|پیام‌های اخیر|پیشنهاد در هر گروه|پیش‌بینی در ورودی خالی|بازنشانی پیش‌بینی|تطبیقی|انواع مدخل',
  }
  const labels = () => (strings[i18n.getLang()] || strings.en).split('|')
  const ids = ['model','advanced','shortcuts','lang','layers','dict','frequent','import','browse','metrics']
  function usePanels() {
    const [open, setOpen] = React.useState(config.readPanels)
    const [expand, collapse] = labels()
    const all = ids.every(id => open.includes(id))
    const save = next => { config.savePanels(next); setOpen(next) }
    const action = (title, next, disabled) => E('button', {
      type:'button', disabled, onClick:()=>save(next),
      style:{ background:'transparent', color:'inherit', opacity:disabled ? .45 : 1,
        cursor:disabled ? 'default' : 'pointer', fontSize:12, border:0, padding:'5px 0' },
    }, title)
    const toolbar = E('div', { style:{ display:'flex', gap:16, justifyContent:'flex-end' } },
      action(expand, ids, all), action(collapse, [], !open.length))
    function panel(id, title, hint, ...children) {
      const shown = open.includes(id)
      const region = 'svb-panel-' + id
      return E('section', { key:id, 'data-svb-panel':id,
        style:{ minWidth:0, borderBottom:'1px solid var(--dsw-alias-border-l2,#8884)' } },
        E('button', { type:'button', 'aria-expanded':shown, 'aria-controls':region,
          onClick:()=>save(shown ? open.filter(key=>key!==id) : open.concat(id)),
          style:{display:'flex',alignItems:'center',gap:10,width:'100%',color:'inherit',font:'inherit',
            textAlign:'start',cursor:'pointer',padding:'10px 2px',border:0,background:'transparent'} },
          E('strong',{style:{fontSize:13,flexShrink:0,maxWidth:'75%'}},title),
          E('span',{style:{marginInlineStart:'auto',fontSize:12,opacity:.7,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}},hint),
          E('span',{'aria-hidden':true,style:{display:'block',width:6,height:6,flexShrink:0,marginInline:'4px',
            borderRight:'1.5px solid currentColor',borderBottom:'1.5px solid currentColor',transform:shown?'rotate(225deg)':'rotate(45deg)'}})),
        E('div',{ id:region,hidden:!shown,style:{display:shown?'flex':'none',flexDirection:'column',gap:6,padding:'0 2px 12px'} },...children))
    }
    return { panel, toolbar, open }
  }
  return { labels, usePanels }
})
