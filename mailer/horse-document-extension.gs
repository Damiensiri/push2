function documentMail_(payload) {
  const token = String(payload.token || "");
  if (!/^[a-f0-9-]{36}$/.test(token)) return reponseJson_({ok:false});
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const key = "horse-document:" + token;
    const cache = CacheService.getScriptCache();
    if (cache.get(key)) return reponseJson_({ok:true,duplicate:true});
    const response = UrlFetchApp.fetch("https://ecurie-notifications-prod.damiensiri-pro.workers.dev/api/horse-document-mail/resolve", {
      method:"post",contentType:"application/json",payload:JSON.stringify({token}),muteHttpExceptions:true
    });
    if (response.getResponseCode() !== 200) return reponseJson_({ok:false});
    const data = JSON.parse(response.getContentText());
    if (!data.recipients.length) return reponseJson_({ok:true,noRecipient:true});
    if (MailApp.getRemainingDailyQuota() - data.recipients.length < 10) return reponseJson_({ok:false});
    const link = "https://app.damiensiri.com/mes-chevaux.html?cheval=" + data.horseId + "#horseDocuments";
    cache.put(key,"sent",21600);
    let count = 0;
    for (const recipient of data.recipients) {
      try {
        verifierQuota_();
        const customer = recipient;
        if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(customer.email)) continue;
        const body = "Bonjour" + (customer.firstName ? " " + customer.firstName : "") + ",\n\nUn nouveau document est disponible sur la fiche de " + data.horse + ".\n\nConnectez-vous à votre espace client pour le consulter ou le télécharger.\n" + link + "\n\nÉcurie Damien Siri";
        MailApp.sendEmail({to:customer.email,subject:"Nouveau document dans votre espace client",body,name:CONFIG_MAILER.nomExpediteur});
        count++;
      } catch (_) {}
    }
    return reponseJson_({ok:count===data.recipients.length,sent:count>0});
  } catch (_) { return reponseJson_({ok:false}); }
  finally { try { lock.releaseLock(); } catch (_) {} }
}
