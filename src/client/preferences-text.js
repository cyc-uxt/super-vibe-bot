GC.define('preferences-text', function () {
  'use strict'
  const names = 'title inline bar both note check checking current error install installing cancel release manualRestart manual restart failed'.split(' ')
  const languages = {
    'zh-Hans': [
      '候选显示','仅下方虚影','仅上方预览','上下都显示','仅显示虚影时，上方只保留序号和快捷键。',
      '检查更新','正在检查…','已是最新版本。','检查失败，请稍后重试。','确认更新','正在校验并更新…','暂不更新','查看版本和下载',
      '确认后将备份并替换 DSH 插件文件，保留个人词库和设置。完成后需重启 DSH。','请在发布页下载并手动更新。','更新已安装，请重启 DSH。','更新未完成，请重新检查或手动下载。'
    ],
    'zh-Hant': [
      '候選顯示','僅下方虛影','僅上方預覽','上下都顯示','僅顯示虛影時，上方只保留序號和快捷鍵。',
      '檢查更新','正在檢查…','已是最新版本。','檢查失敗，請稍後重試。','確認更新','正在驗證並更新…','暫不更新','查看版本和下載',
      '確認後備份並替換外掛，保留個人詞庫和設定。完成後請重啟 DSH。','請到發佈頁下載並手動更新。','更新已安裝，請重啟 DSH。','更新未完成，請重試或手動下載。'
    ],
    en: [
      'Suggestions','Inline only','Preview above','Both','Inline mode keeps the counter and shortcuts above the input.',
      'Check for updates','Checking…','Up to date.','Check failed. Try again later.','Confirm update','Verifying and installing…','Not now','Release notes and download',
      'Backs up and replaces DSH plugin files. Personal dictionaries and settings are kept. Restart DSH afterwards.','Download and update manually from the release page.','Update installed. Restart DSH.','Update incomplete. Retry or download manually.'
    ],
    ja: ['候補','入力欄のみ','上部のみ','両方','入力欄のみでも上部に番号とキーを表示します。','更新を確認','確認中…','最新版です。','確認できません。','更新する','更新中…','後で','リリースとダウンロード','バックアップして更新します。辞書と設定は保持されます。更新後は DSH を再起動してください。','リリースから手動で更新してください。','更新済み。DSH を再起動してください。','更新できません。再試行してください。'],
    ko: ['추천 표시','입력란만','상단만','둘 다','입력란 모드에서도 상단에 번호와 단축키를 표시합니다.','업데이트 확인','확인 중…','최신 버전입니다.','확인 실패','업데이트 설치','업데이트 중…','나중에','릴리스 및 다운로드','백업 후 업데이트합니다. 사전과 설정을 유지합니다. DSH를 다시 시작하세요.','릴리스에서 직접 업데이트하세요.','업데이트 완료. DSH를 다시 시작하세요.','업데이트 실패. 다시 시도하세요.'],
    de: ['Vorschläge','Im Text','Oben','Beides','Nummer und Tasten bleiben oben sichtbar.','Nach Updates suchen','Suche…','Aktuell.','Prüfung fehlgeschlagen.','Update bestätigen','Installation…','Später','Release und Download','Sicherung vor dem Update. Wörterbuch und Einstellungen bleiben erhalten. Danach DSH neu starten.','Manuell über die Release-Seite aktualisieren.','Installiert. DSH neu starten.','Update fehlgeschlagen. Erneut versuchen.'],
    fr: ['Suggestions','Dans le texte','En haut','Les deux','Le numéro et les raccourcis restent en haut.','Vérifier les mises à jour','Vérification…','À jour.','Vérification impossible.','Confirmer la mise à jour','Installation…','Plus tard','Version et téléchargement','Sauvegarde avant installation. Dictionnaire et réglages conservés. Redémarrez DSH ensuite.','Mise à jour manuelle depuis la page de publication.','Installation terminée. Redémarrez DSH.','Échec de la mise à jour. Réessayez.'],
    es: ['Sugerencias','En el texto','Arriba','Ambas','El número y los atajos siguen arriba.','Buscar actualizaciones','Buscando…','Al día.','Error al comprobar.','Confirmar actualización','Instalando…','Ahora no','Versión y descarga','Se crea una copia de seguridad y se conservan el diccionario y los ajustes. Reinicia DSH después.','Descarga e instala desde la página de la versión.','Instalado. Reinicia DSH.','No se pudo actualizar. Vuelve a intentarlo.'],
    tr: ['Öneriler','Satır içi','Üstte','İkisi de','Sıra ve kısayollar üstte kalır.','Güncellemeleri denetle','Denetleniyor…','Güncel.','Denetim başarısız.','Güncellemeyi onayla','Yükleniyor…','Şimdi değil','Sürüm ve indirme','Yedek alınır. Sözlük ve ayarlar korunur. Ardından DSH uygulamasını yeniden başlatın.','Sürüm sayfasından elle güncelleyin.','Yüklendi. DSH uygulamasını yeniden başlatın.','Güncellenemedi. Yeniden deneyin.'],
    fa: ['پیشنهادها','داخل متن','بالا','هر دو','شماره و میانبرها در بالا می‌مانند.','بررسی به‌روزرسانی','در حال بررسی…','به‌روز است.','بررسی ناموفق بود.','تأیید به‌روزرسانی','در حال نصب…','بعداً','نسخه و دانلود','پشتیبان تهیه می‌شود و واژه‌نامه و تنظیمات حفظ می‌شوند. سپس DSH را دوباره اجرا کنید.','از صفحه انتشار دستی نصب کنید.','نصب شد. DSH را دوباره اجرا کنید.','نصب انجام نشد. دوباره تلاش کنید.']
  }
  function labels(code) {
    const text = Object.fromEntries(names.map((key,i)=>[key,languages[code]?.[i] || languages.en[i]]))
    const reasons = {
      quota:'GitHub 查询次数已达上限，请稍后再试。',
      timeout:'连接 GitHub 超时，请检查网络后再试。',
      release:'未能读取稳定版本，请查看发布页。',
      network:'无法连接 GitHub，请检查网络或代理设置。',
      origin:'DSH 未允许检查更新，请从本机 DSH 窗口重试。',
      service:'更新服务未就绪，请完全退出并重新打开 DSH。'
    }
    text.reason = key => code==='zh-Hans' ? reasons[key] || reasons.service :
      text.error+' ('+(Object.hasOwn(reasons,key)?key:'service')+')'
    return text
  }
  return { labels }
})
