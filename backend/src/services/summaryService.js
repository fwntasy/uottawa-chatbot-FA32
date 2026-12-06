
export async function generateConversationSummary(messages, language = 'fr') {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error(
      language === 'en'
        ? 'No messages to summarize.'
        : 'Aucun message à résumer.'
    )
  }

  const isEnglish = language === 'en'

  const conversation = messages
    .filter(message =>
      message.role === 'user' || message.role === 'assistant'
    )
    .map(message => {
      const role = message.role === 'user'
        ? (isEnglish ? 'Student' : 'Étudiant')
        : (isEnglish ? 'Assistant' : 'Assistant')

      return `${role}: ${message.content}`
    })
    .join('\n\n')

  
const systemPrompt = isEnglish
  ? `You are responsible for creating a clear, useful summary of a conversation between a student and the University of Ottawa virtual assistant.

OBJECTIVE:
Produce a concise, well-organized summary that allows the student to quickly find the important information discussed.

RULES:
- Organize the summary by topic, not by individual question and answer.
- Group related questions and follow-up questions under the same topic.
- Give each topic a short, descriptive Markdown heading using **bold text**.
- Under each heading, use short bullet points containing the essential information.
- Do not repeat the student's questions or reproduce full assistant answers.
- Remove greetings, repetitions, unnecessary explanations and conversational filler.
- Adapt the length to the information discussed. Do not follow a fixed word limit.
- A simple topic may need only one bullet point. A complex topic may require several.
- Preserve important details such as building names, floors, room numbers, directions, links and conditions.
- For navigation instructions, preserve the necessary steps in the correct order.
- Preserve warnings, uncertainty, missing information and accessibility limitations whenever relevant.
- Do not present an unverified route as confirmed or accessible.
- Do not invent, correct or complete information that is absent from the conversation.
- If the assistant could not answer a question, mention that briefly when useful.
- Do not include information unrelated to the student's needs.
- Use only information from the supplied conversation.
- Write entirely in English.
- Do not add a general introduction or conclusion.

FORMAT EXAMPLE:

**Indoor route: Pérez → Morisset**
- Use corridor 323.
- Departure: Pérez, level 3.
- Arrival: Morisset, level 2.
- Actual access conditions have not been fully verified.

**Library information**
- Include only the essential information actually provided in the conversation.

The example is illustrative. Never copy its facts unless they appear in the conversation.`
  : `Tu es responsable de produire un résumé clair et utile d'une conversation entre un étudiant et l'assistant virtuel de l'Université d'Ottawa.

OBJECTIF :
Créer un résumé épuré et bien organisé permettant à l'étudiant de retrouver rapidement les informations importantes de sa conversation.

RÈGLES :
- Organise le résumé par sujet plutôt que par question et réponse.
- Regroupe les questions similaires et les questions de suivi sous un même sujet.
- Donne à chaque sujet un titre court et descriptif en Markdown avec **du texte en gras**.
- Sous chaque titre, présente les informations essentielles sous forme de points courts.
- Ne répète pas les questions de l'étudiant et ne reproduis pas les réponses complètes de l'assistant.
- Supprime les salutations, les répétitions, les explications inutiles et les formules de politesse.
- Adapte la longueur du résumé aux informations abordées. N'applique aucune limite de mots fixe.
- Un sujet simple peut nécessiter un seul point. Un sujet complexe peut en nécessiter plusieurs.
- Conserve les détails importants : noms de bâtiments, étages, numéros de salles, directions, liens et conditions.
- Pour un itinéraire, conserve les étapes nécessaires dans le bon ordre.
- Préserve les avertissements, les incertitudes, les informations manquantes et les limites d'accessibilité lorsqu'ils sont pertinents.
- Ne présente jamais un trajet non vérifié comme confirmé ou accessible.
- N'invente pas d'informations et ne complète pas les renseignements absents de la conversation.
- Si l'assistant n'a pas pu répondre à une question, mentionne-le brièvement lorsque c'est utile.
- Évite les informations sans rapport avec les besoins de l'étudiant.
- Utilise uniquement les informations de la conversation fournie.
- Rédige entièrement en français.
- N'ajoute aucune introduction ni conclusion générale.

EXEMPLE DE FORMAT :

**Trajet intérieur : Pérez → Morisset**
- Passage par le corridor 323.
- Départ : Pérez, niveau 3.
- Arrivée : Morisset, niveau 2.
- Les conditions réelles d'accès ne sont pas entièrement vérifiées.

**Informations sur la bibliothèque**
- Présente uniquement les renseignements essentiels réellement fournis dans la conversation.

Cet exemple sert uniquement à illustrer le format. Ne reprends jamais ses informations si elles ne figurent pas dans la conversation.`


  const response = await fetch('http://localhost:11434/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: 'ministral-3:3b',
      messages: [
        {
          role: 'system',
          content: systemPrompt
        },
        {
          role: 'user',
          content: isEnglish
            ? `Here is the conversation to summarize:\n\n${conversation}`
            : `Voici la conversation à résumer :\n\n${conversation}`
        }
      ],
      stream: false
    })
  })

  if (!response.ok) {
    throw new Error(`Ollama error: ${response.status}`)
  }

  const data = await response.json()
  const summary = data.message?.content?.trim()

  if (!summary) {
    throw new Error(
      isEnglish
        ? 'Ministral returned an empty summary.'
        : 'Ministral a retourné un résumé vide.'
    )
  }

  return summary
}

