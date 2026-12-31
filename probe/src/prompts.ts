// The wording of prompts, in the languages of the Publications we know.

/** Words that ask for money, or for the subscription it buys. */
export const PAY = String.raw`assin(?:e|ar)\b(?! (?:[ao]s?|uma?|este|esse|esta|essa) (?:escritura|contrato|acordo|documento|termo|decreto|lei|carta|manifesto|cheque))|assinantes?\b|assinatura\b(?! (?:digital|eletr[ôo]nica))|subscri(?:be|ber|ption)|suscr[ií]b|suscriptor|suscripci|prenumer|subskryp|abonnez|abonn[ée]s?\b|s'abonner|abonnement|abonnier|abonnent|abbonat|abbonar|abbonament|members? only|for members\b|become a member|hazte soci|para soci[oa]s`;
/** Words that say the text is held back, without saying what for. */
export const HELD = String.raw`exclusiv[oa]s? para|dost[eę]p do|limite de (?:mat[ée]rias|leitura|artigos|not[íi]cias|acessos)|free articles?|(?:mat[ée]rias|artigos|not[íi]cias|art[íi]culos|articles) gratuit[oa]?s|continue reading|keep reading|lire la suite|weiterlesen|continuare a leggere|r[ée]serv[ée]e? aux`;
export const REGISTER = String.raw`cadastr|crie (?:a )?(?:sua )?conta|registe-se|registre-se|create (?:an? |your )?(?:free )?account|(?:informe|digite|insira) (?:o )?(?:seu )?(?:melhor )?e-?mail|enter your e-?mail|register (?:to|for|now|free)|sign up to|reg[íi]strate|zarejestruj|cr[ée]ez (?:un|votre) compte|inscrivez-vous|registrieren|registrati\b`;
export const LOGIN = String.raw`fa[çc]a (?:o )?(?:seu )?login|entre (?:com|na) sua conta|sign in to|log in to|inicia sesi[óo]n|zaloguj|anmelden|einloggen|connectez-vous|accedi\b`;

/** Words that make a prompt the price of reading on, which an ad for a subscription isn't. */
export const TO_READ_ON = String.raw`\b(?:para|to) (?:continu|terminar|ler\b|leer\b|read\b|unlock|finish|desbloque|liberar|acessar|access\b|ter acesso)(?! (?:depois|mais tarde|despu[ée]s|later))|continu(?:e|ar) (?:lendo|a ler|a leitura|leyendo|reading)|keep reading|(?:leia|libere|desbloque(?:ie|ar)) (?:o |este |todo |todos |esta |a )(?:o )?(?:conte[úu]do|mat[ée]ria|artigo|texto|not[íi]cia)|^desbloquear|limite de (?:mat[ée]rias|leitura|artigos|not[íi]cias|acessos)`;

/** Words that make a prompt, whatever it asks for. */
export const PROMPT = [PAY, HELD, REGISTER, LOGIN, TO_READ_ON].join('|');
