function activityCancellationMail_(payload) {
  if (!Number.isInteger(payload.notificationId) || payload.notificationId < 1 ||
      !/^[a-f0-9-]{36}$/.test(String(payload.token || ""))) {
    return reponseJson_({ok:false,error:"Annulation invalide"});
  }
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const key = "activity-cancellation:" + payload.notificationId + ":" + payload.token;
    const cache = CacheService.getScriptCache();
    if (cache.get(key) === "sent") return reponseJson_({ok:true,duplicate:true});
    const response = UrlFetchApp.fetch("https://ecurie-notifications-prod.damiensiri-pro.workers.dev/api/activity-mail/resolve", {
      method:"post",contentType:"application/json",
      payload:JSON.stringify({id:payload.notificationId,token:payload.token}),muteHttpExceptions:true
    });
    if (response.getResponseCode() !== 200) return reponseJson_({ok:false,error:"Annulation indisponible"});
    const booking = JSON.parse(response.getContentText());
    if (!booking.recipients.length) return reponseJson_({ok:true,noRecipient:true});
    if (MailApp.getRemainingDailyQuota() < booking.recipients.length) {
      return reponseJson_({ok:false,error:"Quota email insuffisant"});
    }
    const activity = booking.activity === "longe" ? "longe" : "liberté";
    const subject = "Annulation de votre réservation de " + activity;
    const slot = formaterDate_(booking.date) + " de " + booking.start + " à " + booking.finish;
    for (const recipient of booking.recipients) {
      verifierQuota_();
      const email = String(recipient.email || "").trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Adresse email invalide.");
      const body = "Bonjour " + (recipient.firstName || "") + ",\n\n" +
        "Votre réservation de " + activity + " pour " + booking.horse +
        " a été annulée.\n" + booking.space + " · " + slot + "\n\n" +
        "Motif : " + booking.reason + "\n\nÉcurie Damien Siri";
      MailApp.sendEmail({to:email,subject,body,name:CONFIG_MAILER.nomExpediteur});
    }
    cache.put(key,"sent",21600);
    return reponseJson_({ok:true,sent:true});
  } catch (error) {
    return reponseJson_({ok:false,error:"Envoi incomplet ou indisponible"});
  } finally { try { lock.releaseLock(); } catch (_) {} }
}
