import type { DeliveryStatus, Locale } from '@mystery-claus/shared';

export type BackendLocale = Locale;

const SUPPORTED_LOCALES: ReadonlySet<string> = new Set(['ru', 'kk', 'en']);

export function normalizeLocale(locale?: string | null): BackendLocale {
  if (!locale) return 'ru';
  const normalized = locale.trim().toLowerCase().slice(0, 2);
  if (SUPPORTED_LOCALES.has(normalized)) {
    return normalized as BackendLocale;
  }
  return 'ru';
}

export function localeFromTelegramCode(languageCode?: string | null): BackendLocale {
  if (!languageCode) return 'ru';
  const code = languageCode.trim().toLowerCase();
  if (code === 'kk' || code.startsWith('kk-') || code.startsWith('kk_')) return 'kk';
  if (code === 'en' || code.startsWith('en-') || code.startsWith('en_')) return 'en';
  return 'ru';
}

const MESSAGES = {
  ru: {
    // Notifications — strict anonymity: never reveal giver name before REVEAL_AVAILABLE
    'notif.drawCompleted.title': 'Жеребьёвка в «{groupTitle}» прошла!',
    'notif.drawCompleted.body':
      'Зайди в Mystery Claus, чтобы узнать своего получателя и посмотреть его вишлист.',

    'notif.drawFailedNotEnough.title': 'Автожеребьёвка в «{groupTitle}» не состоялась',
    'notif.drawFailedNotEnough.body':
      'Для проведения жеребьёвки нужно минимум 3 участника. Пригласи друзей и запусти жеребьёвку вручную или обнови дату.',

    'notif.drawFailedImpossible.title': 'Автожеребьёвка в «{groupTitle}» невозможна',
    'notif.drawFailedImpossible.body':
      'Текущие правила исключений не позволяют распределить пары. Ослабь ограничения в настройках группы и попробуй снова.',

    'notif.drawFailedMutual.title': 'Автожеребьёвка в «{groupTitle}» требует внимания',
    'notif.drawFailedMutual.body':
      'С текущими исключениями жеребьёвка возможна только со взаимными парами. Ослабь исключения или запусти жеребьёвку с разрешением взаимных пар.',

    'notif.chatFromSanta.title': 'Тебе написал твой Тайный Санта!',
    'notif.chatFromSanta.body': 'Новое сообщение в группе «{groupTitle}»: «{preview}»',

    'notif.chatFromRecipient.title': 'Тебе написал твой получатель!',
    'notif.chatFromRecipient.body': 'Новое сообщение в группе «{groupTitle}»: «{preview}»',

    'notif.giftBought.title': 'Твой Тайный Санта уже купил подарок! 🎁',
    'notif.giftBought.body': 'В группе «{groupTitle}» подарок для тебя уже готов!',

    'notif.deliveryUpdated.title': 'Обновление доставки в «{groupTitle}» 📦',
    'notif.deliveryUpdated.body': '{statusText}.{trackingSuffix}',
    'notif.deliveryUpdated.trackingSuffix': ' Код / трек: {trackingCode}',

    'notif.giftReceived.title': 'Твой подарок получен! 🎉',
    'notif.giftReceived.body':
      'Твой получатель в группе «{groupTitle}» отметил, что получил подарок!',

    'notif.reminder3d.title': 'До вручения в «{groupTitle}» осталось 3 дня!',
    'notif.reminder3d.body':
      'Проверь статус подарка и не забудь отметить покупку или доставку в Mystery Claus.',

    'notif.reminder1d.title': 'Завтра день вручения в «{groupTitle}»! 🎄',
    'notif.reminder1d.body': 'Убедись, что подарок готов к вручению или доставлен в ПВЗ!',

    'notif.eventDay.title': 'Сегодня день вручения в «{groupTitle}»! 🎁',
    'notif.eventDay.body':
      'Время вручить или забрать подарок! Не забудь нажать «Подарок получен» в приложении — как только все получат подарки, откроется раскрытие Тайных Сант.',

    'notif.eventOverdue.title': 'Ждём подтверждения подарков в «{groupTitle}» ⏳',
    'notif.eventOverdue.body':
      'День вручения уже прошёл, а группа ждёт финальных отметок, чтобы открыть раскрытие! Проверь статус подарка и отметь покупку или получение.',

    'notif.revealAvailable.title': 'Раскрытие в «{groupTitle}» открыто! ✨',
    'notif.revealAvailable.body':
      'Нажми, чтобы узнать, кто был твоим Тайным Сантой, и оставить благодарность с фото подарка!',

    'notif.thankYouReceived.title': 'Тебе прислали благодарность за подарок! 💝',
    'notif.thankYouReceived.body': 'В группе «{groupTitle}»: «{preview}»',

    'notif.detectiveRoundAdded.title': 'Новая улика в «{groupTitle}»! 🔍',
    'notif.detectiveRoundAdded.body': 'Ведущий открыл этап «{roundTitle}». Загляни на детективный стол!',

    'notif.detectiveClueSubmitted.title': 'Тайный Санта оставил улику! 🕵️',
    'notif.detectiveClueSubmitted.body': 'На детективном столе в «{groupTitle}» открылась новая подсказка.',

    'notif.dropoutReassigned.title': 'Новый получатель в «{groupTitle}» 🔄',
    'notif.dropoutReassigned.body':
      'Один из участников вышел из группы — мы автоматически подобрали нового получателя, чтобы никто не остался без подарка.',

    // Delivery status descriptions (for notifications)
    'delivery.status.NONE': 'Статус доставки обновлён',
    'delivery.status.PREPARING': 'Санта готовит посылку к отправке',
    'delivery.status.SHIPPED': 'Твой подарок уже в пути в ПВЗ!',
    'delivery.status.READY_FOR_PICKUP': 'Подарок прибыл в ПВЗ — можно забирать!',
    'delivery.status.DELIVERED': 'Доставка завершена',

    // Shared UI/chat labels
    'chat.secretSantaName': 'Тайный Санта',
    'user.deletedName': 'Удалённый участник',
    'app.openButton': '🎁 Открыть Mystery Claus',
    'email.openButton': 'Открыть Mystery Claus',

    // Telegram Bot replies
    'bot.privateChatOnly':
      '🔒 В целях приватности и безопасности вход и привязка аккаунта доступны только в личном чате со мной. Нажми на моё имя и напиши /start в личные сообщения.',
    'bot.invalidToken':
      'Ссылка входа устарела или уже использована. Вернитесь в приложение и попробуйте снова.',
    'bot.authConfirmed':
      '🎅 Привет, {name}!\n\nВход в Mystery Claus подтверждён — возвращайся в браузер. Сюда будут приходить мгновенные уведомления о жеребьёвке и анонимных сообщениях!',
    'bot.linkConfirmed':
      '✅ Telegram успешно привязан к твоему профилю Mystery Claus! Теперь все уведомления будут приходить сюда.',
    'bot.alreadyLinked':
      'Этот Telegram-аккаунт уже привязан к другому профилю Mystery Claus.',
    'bot.welcome':
      '🎄 Добро пожаловать в Mystery Claus!\n\nОрганизуй анонимный обмен подарками «Тайный Санта» с ИИ-вишлистом, анонимным чатом и доставкой до ПВЗ.',
  },

  kk: {
    // Notifications — strict anonymity: never reveal giver name before REVEAL_AVAILABLE
    'notif.drawCompleted.title': '«{groupTitle}» тобында жеребе өтті!',
    'notif.drawCompleted.body':
      'Сыйлық алатын қатысушыңды білу және оның тілектер тізімін көру үшін Mystery Claus-қа кір.',

    'notif.drawFailedNotEnough.title': '«{groupTitle}» тобында автожеребе өтпеді',
    'notif.drawFailedNotEnough.body':
      'Жеребе өткізу үшін кемінде 3 қатысушы қажет. Достарыңды шақырып, жеребені қолмен іске қос немесе күнін жаңарт.',

    'notif.drawFailedImpossible.title': '«{groupTitle}» тобында автожеребе мүмкін емес',
    'notif.drawFailedImpossible.body':
      'Ағымдағы шектеулер бойынша жұптарды бөлу мүмкін емес. Топ баптауларында шектеулерді азайтып, қайта көр.',

    'notif.drawFailedMutual.title': '«{groupTitle}» тобында автожеребе назарды қажет етеді',
    'notif.drawFailedMutual.body':
      'Қазіргі шектеулермен жеребе тек өзара жұптармен ғана мүмкін. Шектеулерді жұмсарт немесе өзара жұптарға рұқсат беріп іске қос.',

    'notif.chatFromSanta.title': 'Саған Құпия Аяз Атаң жазды!',
    'notif.chatFromSanta.body': '«{groupTitle}» тобында жаңа хабарлама: «{preview}»',

    'notif.chatFromRecipient.title': 'Саған сыйлық алушың жазды!',
    'notif.chatFromRecipient.body': '«{groupTitle}» тобында жаңа хабарлама: «{preview}»',

    'notif.giftBought.title': 'Құпия Аяз Атаң сыйлықты сатып алды! 🎁',
    'notif.giftBought.body': '«{groupTitle}» тобында саған арналған сыйлық дайын!',

    'notif.deliveryUpdated.title': '«{groupTitle}» тобында жеткізу жаңартылды 📦',
    'notif.deliveryUpdated.body': '{statusText}.{trackingSuffix}',
    'notif.deliveryUpdated.trackingSuffix': ' Код / трек: {trackingCode}',

    'notif.giftReceived.title': 'Сыйлығың табысталды! 🎉',
    'notif.giftReceived.body':
      '«{groupTitle}» тобындағы алушың сыйлықты алғанын белгіледі!',

    'notif.reminder3d.title': '«{groupTitle}» тобында сыйлық табыстауға 3 күн қалды!',
    'notif.reminder3d.body':
      'Сыйлық мәртебесін тексеріп, Mystery Claus-та сатып алу немесе жеткізуді белгілеуді ұмытпа.',

    'notif.reminder1d.title': 'Ертең «{groupTitle}» тобында сыйлық табыстау күні! 🎄',
    'notif.reminder1d.body': 'Сыйлықтың дайын екеніне немесе ПВЗ-ға жеткізілгеніне көз жеткіз!',

    'notif.eventDay.title': 'Бүгін «{groupTitle}» тобында сыйлық табыстау күні! 🎁',
    'notif.eventDay.body':
      'Сыйлықты табыстайтын немесе алып кететін уақыт келді! Қосымшада «Сыйлық алынды» деп белгілеуді ұмытпа — бәрі растаған соң Құпия Аяз Аталар ашылады.',

    'notif.eventOverdue.title': '«{groupTitle}» тобында сыйлықтарды растауды күтудеміз ⏳',
    'notif.eventOverdue.body':
      'Сыйлық табыстау күні өтіп кетті, ал топ құпияны ашу үшін соңғы белгілерді күтіп отыр! Сыйлық мәртебесін тексеріп, сатып алуды немесе алғаныңды белгіле.',

    'notif.revealAvailable.title': '«{groupTitle}» тобында құпия ашылды! ✨',
    'notif.revealAvailable.body':
      'Құпия Аяз Атаң кім болғанын біліп, сыйлық фотосымен алғыс қалдыру үшін бас!',

    'notif.thankYouReceived.title': 'Саған сыйлық үшін алғыс келді! 💝',
    'notif.thankYouReceived.body': '«{groupTitle}» тобында: «{preview}»',

    'notif.detectiveRoundAdded.title': '«{groupTitle}» тобында жаңа айғақ! 🔍',
    'notif.detectiveRoundAdded.body': 'Жүргізуші «{roundTitle}» кезеңін ашты. Детектив үстеліне қара!',

    'notif.detectiveClueSubmitted.title': 'Құпия Аяз Ата айғақ қалдырды! 🕵️',
    'notif.detectiveClueSubmitted.body': '«{groupTitle}» детектив үстелінде жаңа кеңес ашылды.',

    'notif.dropoutReassigned.title': '«{groupTitle}» тобында жаңа алушы 🔄',
    'notif.dropoutReassigned.body':
      'Қатысушылардың бірі топтан шықты — ешкім сыйлықсыз қалмауы үшін саған жаңа алушы автоматты түрде таңдалды.',

    // Delivery status descriptions
    'delivery.status.NONE': 'Жеткізу мәртебесі жаңартылды',
    'delivery.status.PREPARING': 'Аяз Ата сәлемдемені жіберуге дайындап жатыр',
    'delivery.status.SHIPPED': 'Сыйлығың ПВЗ-ға жолға шықты!',
    'delivery.status.READY_FOR_PICKUP': 'Сыйлық ПВЗ-ға келді — алып кетуге болады!',
    'delivery.status.DELIVERED': 'Жеткізу аяқталды',

    // Shared UI/chat labels
    'chat.secretSantaName': 'Құпия Аяз Ата',
    'user.deletedName': 'Жойылған қатысушы',
    'app.openButton': '🎁 Mystery Claus ашу',
    'email.openButton': 'Mystery Claus ашу',

    // Telegram Bot replies
    'bot.privateChatOnly':
      '🔒 Құпиялылық пен қауіпсіздік үшін кіру және аккаунтты байланыстыру тек менімен жеке чатта қолжетімді. Атымды басып, жеке хабарламада /start жаз.',
    'bot.invalidToken':
      'Кіру сілтемесінің мерзімі өтіп кетті немесе бұрын қолданылған. Қосымшаға оралып, қайта көріңіз.',
    'bot.authConfirmed':
      '🎅 Сәлем, {name}!\n\nMystery Claus-қа кіру расталды — браузерге орал. Жеребе мен анонимді хабарламалар туралы жедел хабарландырулар осында келеді!',
    'bot.linkConfirmed':
      '✅ Telegram Mystery Claus профиліңе сәтті байланыстырылды! Енді барлық хабарландырулар осында келеді.',
    'bot.alreadyLinked':
      'Бұл Telegram аккаунты басқа Mystery Claus профиліне бұрыннан байланыстырылған.',
    'bot.welcome':
      '🎄 Mystery Claus-қа қош келдің!\n\nЖИ-тілектер тізімі, анонимді чат және ПВЗ-ға жеткізуі бар «Құпия Аяз Ата» сыйлық алмасуын ұйымдастыр.',
  },

  en: {
    // Notifications — strict anonymity: never reveal giver name before REVEAL_AVAILABLE
    'notif.drawCompleted.title': 'The draw in "{groupTitle}" is complete!',
    'notif.drawCompleted.body':
      'Open Mystery Claus to see who you got and check out their wishlist.',

    'notif.drawFailedNotEnough.title': 'Auto-draw in "{groupTitle}" could not run',
    'notif.drawFailedNotEnough.body':
      'At least 3 participants are required for the draw. Invite more friends and run the draw manually or update the draw date.',

    'notif.drawFailedImpossible.title': 'Auto-draw in "{groupTitle}" is impossible',
    'notif.drawFailedImpossible.body':
      'The current exclusion rules leave no valid assignment. Relax some exclusions in group settings and try again.',

    'notif.drawFailedMutual.title': 'Auto-draw in "{groupTitle}" needs your attention',
    'notif.drawFailedMutual.body':
      'With the current exclusions, only mutual gift pairs are possible. Relax exclusions or trigger the draw allowing mutual pairs.',

    'notif.chatFromSanta.title': 'Your Secret Santa sent you a message!',
    'notif.chatFromSanta.body': 'New message in "{groupTitle}": "{preview}"',

    'notif.chatFromRecipient.title': 'Your gift recipient sent you a message!',
    'notif.chatFromRecipient.body': 'New message in "{groupTitle}": "{preview}"',

    'notif.giftBought.title': 'Your Secret Santa bought your gift! 🎁',
    'notif.giftBought.body': 'Your gift in "{groupTitle}" is ready!',

    'notif.deliveryUpdated.title': 'Delivery update in "{groupTitle}" 📦',
    'notif.deliveryUpdated.body': '{statusText}.{trackingSuffix}',
    'notif.deliveryUpdated.trackingSuffix': ' Pickup / tracking code: {trackingCode}',

    'notif.giftReceived.title': 'Your gift has been received! 🎉',
    'notif.giftReceived.body':
      'Your recipient in "{groupTitle}" marked that they received your gift!',

    'notif.reminder3d.title': '3 days left until gift exchange in "{groupTitle}"!',
    'notif.reminder3d.body':
      'Check your gift status and remember to mark it as bought or shipped in Mystery Claus.',

    'notif.reminder1d.title': 'Tomorrow is gift day in "{groupTitle}"! 🎄',
    'notif.reminder1d.body':
      'Make sure your gift is ready to hand over or delivered to the pickup point!',

    'notif.eventDay.title': 'Today is gift day in "{groupTitle}"! 🎁',
    'notif.eventDay.body':
      'Time to hand over or pick up your gift! Remember to mark "Gift received" in the app so the group can unlock the final Secret Santa reveal.',

    'notif.eventOverdue.title': 'Waiting on final gift confirmations in "{groupTitle}" ⏳',
    'notif.eventOverdue.body':
      'Gift handover day has passed and everyone is waiting on the final confirmations to unlock the reveal! Check your gift status and mark it bought or received.',

    'notif.revealAvailable.title': 'The reveal in "{groupTitle}" is now open! ✨',
    'notif.revealAvailable.body':
      'Tap to discover who your Secret Santa was and send a thank-you note with a gift photo!',

    'notif.thankYouReceived.title': 'You received a thank-you note! 💝',
    'notif.thankYouReceived.body': 'In "{groupTitle}": "{preview}"',

    'notif.detectiveRoundAdded.title': 'New clue wave in "{groupTitle}"! 🔍',
    'notif.detectiveRoundAdded.body': 'The host opened "{roundTitle}". Check the detective desk!',

    'notif.detectiveClueSubmitted.title': 'Your Secret Santa dropped a clue! 🕵️',
    'notif.detectiveClueSubmitted.body': 'A new clue has appeared on your detective board in "{groupTitle}".',

    'notif.dropoutReassigned.title': 'Updated gift recipient in "{groupTitle}" 🔄',
    'notif.dropoutReassigned.body':
      'A participant left the group — we automatically reassigned your recipient so nobody is left without a gift.',

    // Delivery status descriptions
    'delivery.status.NONE': 'Delivery status updated',
    'delivery.status.PREPARING': 'Santa is preparing your parcel for shipping',
    'delivery.status.SHIPPED': 'Your gift is on its way to the pickup point!',
    'delivery.status.READY_FOR_PICKUP': 'Your gift arrived at the pickup point — ready to pick up!',
    'delivery.status.DELIVERED': 'Delivery completed',

    // Shared UI/chat labels
    'chat.secretSantaName': 'Secret Santa',
    'user.deletedName': 'Deleted member',
    'app.openButton': '🎁 Open Mystery Claus',
    'email.openButton': 'Open Mystery Claus',

    // Telegram Bot replies
    'bot.privateChatOnly':
      '🔒 For your privacy and security, sign-in and account linking are only available in a private chat with me. Tap my name and send /start in a private message.',
    'bot.invalidToken':
      'This login link has expired or has already been used. Return to the app and try again.',
    'bot.authConfirmed':
      '🎅 Hi, {name}!\n\nYour Mystery Claus login is confirmed — head back to your browser. You will receive instant notifications here about draws and anonymous messages!',
    'bot.linkConfirmed':
      '✅ Telegram has been linked to your Mystery Claus profile! You will now receive all notifications here.',
    'bot.alreadyLinked':
      'This Telegram account is already linked to another Mystery Claus profile.',
    'bot.welcome':
      '🎄 Welcome to Mystery Claus!\n\nOrganize an anonymous Secret Santa gift exchange with an AI wishlist, anonymous chat, and pickup-point delivery.',
  },
} as const;

export type BackendTranslationKey = keyof (typeof MESSAGES)['ru'];

export function tBackend(
  locale: string | null | undefined,
  key: BackendTranslationKey,
  params?: Record<string, string | number>,
): string {
  const lang = normalizeLocale(locale);
  let template: string = MESSAGES[lang][key] ?? MESSAGES.ru[key];
  if (!params) return template;

  for (const [paramKey, value] of Object.entries(params)) {
    template = template.replaceAll(`{${paramKey}}`, String(value));
  }
  return template;
}

export function getDeliveryStatusLabel(
  locale: string | null | undefined,
  status: DeliveryStatus | string,
): string {
  const key = `delivery.status.${status}` as BackendTranslationKey;
  const lang = normalizeLocale(locale);
  if (key in MESSAGES[lang]) {
    return MESSAGES[lang][key];
  }
  return MESSAGES[lang]['delivery.status.NONE'];
}
