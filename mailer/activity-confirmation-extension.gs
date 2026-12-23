function activityConfirmationMail_(payload) {
  if (!Number.isInteger(payload.notificationId) || payload.notificationId < 1 ||
      !/^[a-f0-9-]{36}$/.test(String(payload.token || ""))) {
    return reponseJson_({ok:false,definitelyNotSent:true,error:"Réservation invalide"});
  }
  const lock = LockService.getScriptLock();
  let attempted = false;
  try {
    lock.waitLock(10000);
    const key = "activity-confirmation:" + payload.notificationId + ":" + payload.token;
    const cache = CacheService.getScriptCache();
    if (cache.get(key) === "sent") return reponseJson_({ok:true,duplicate:true});
    const response = UrlFetchApp.fetch("https://ecurie-notifications-prod.damiensiri-pro.workers.dev/api/activity-mail/resolve", {
      method:"post",contentType:"application/json",
      payload:JSON.stringify({id:payload.notificationId,token:payload.token,type:payload.type}),muteHttpExceptions:true
    });
    if (response.getResponseCode() !== 200) return reponseJson_({ok:false,definitelyNotSent:true,error:"Réservation indisponible"});
    const booking = JSON.parse(response.getContentText());
    const recipients = booking.recipients.filter(customer => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(customer.email || "").trim()));
    if (!recipients.length) return reponseJson_({ok:true,noRecipient:true});
    if (MailApp.getRemainingDailyQuota() < recipients.length) {
      return reponseJson_({ok:false,definitelyNotSent:true,error:"Quota email insuffisant"});
    }
    const activity = booking.activity === "longe" ? "longe" : "liberté";
    const subject = "Confirmation de votre réservation de " + activity;
    const reminder = booking.activity === "longe"
      ? "\n\nRappel\nPendant votre créneau de longe, les autres cavaliers peuvent continuer à utiliser l’espace pour travailler leur cheval."
      : "";
    const slot = formaterDate_(booking.date) + " de " + booking.start + " à " + booking.finish;
    for (const customer of recipients) {
      verifierQuota_();
      const hello = customer.firstName ? "Bonjour " + customer.firstName : "Bonjour";
      const body = hello + ",\n\nVotre réservation de " + activity + " pour " + booking.horse +
        " est confirmée.\n" + booking.space + " · " + slot + reminder + "\n\nÉcurie Damien Siri";
      attempted = true;
      MailApp.sendEmail({to:customer.email.trim(),subject,body,name:CONFIG_MAILER.nomExpediteur});
    }
    cache.put(key,"sent",21600);
    return reponseJson_({ok:true,sent:true});
  } catch (error) {
    return reponseJson_({ok:false,definitelyNotSent:!attempted,error:"Envoi incomplet ou indisponible"});
  } finally { try { lock.releaseLock(); } catch (_) {} }
}
