import { createHash } from 'node:crypto'
import { pool, transaction } from '../src/db.js'

const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const categories = [
  ['mammal','ssaki','zoogdieren','Fox/Lis/Vos','Otter/Wydra/Otter','Moose/Łoś/Eland','Lynx/Ryś/Lynx','Badger/Borsuk/Das','Wolf/Wilk/Wolf','Seal/Foka/Zeehond','Hare/Zając/Haas'],
  ['bird','ptaki','vogels','Robin/Rudzik/Roodborst','Owl/Sowa/Uil','Swan/Łabędź/Zwaan','Stork/Bocian/Ooievaar','Heron/Czapla/Reiger','Sparrow/Wróbel/Mus','Blackbird/Kos/Merel','Magpie/Sroka/Ekster'],
  ['insect','owady','insecten','Ant/Mrówka/Mier','Bumblebee/Trzmiel/Hommel','Ladybird/Biedronka/Lieveheersbeestje','Dragonfly/Ważka/Libel','Wasp/Osa/Wesp','Beetle/Chrząszcz/Kever','Butterfly/Motyl/Vlinder','Grasshopper/Konik polny/Sprinkhaan'],
  ['reptile','gady','reptielen','Grass snake/Zaskroniec/Ringslang','Gecko/Gekon/Gekko','Iguana/Legwan/Leguaan','Crocodile/Krokodyl/Krokodil','Chameleon/Kameleon/Kameleon','Sea turtle/Żółw morski/Zeeschildpad','Sand lizard/Jaszczurka zwinka/Zandhagedis','Adder/Żmija/Adder']
]

const explanations = [
  ['Mammals feed their young with milk.','Ssaki karmią młode mlekiem.','Zoogdieren voeden hun jongen met melk.'],
  ['Feathers are a feature of birds.','Pióra są cechą ptaków.','Veren zijn kenmerkend voor vogels.'],
  ['Adult insects have six legs.','Dorosłe owady mają sześć nóg.','Volwassen insecten hebben zes poten.'],
  ['This animal has scales, a typical feature of reptiles.','To zwierzę ma łuski, które są typową cechą gadów.',
    'Dit dier heeft schubben, een typisch kenmerk van reptielen.']
]

try {
  const url = new URL(process.env.DATABASE_URL!)
  if (!['localhost','127.0.0.1','[::1]'].includes(url.hostname) || process.env.NODE_ENV === 'production') {
    throw new Error('Use a local development database for the demo.')
  }
  await transaction(async db => {
    await db.query('SELECT pg_advisory_xact_lock(17012028)')
    const sample = (await db.query("SELECT id, checksum FROM question_banks WHERE kind='test' ORDER BY id DESC LIMIT 1")).rows[0]
    if (!sample) throw new Error('Run npm run db:setup first.')
    if ((await db.query("SELECT 1 FROM competitions WHERE NOT is_demo LIMIT 1")).rowCount) {
      throw new Error('A non-demo competition exists. Use a separate local database.')
    }
    async function bank(kind: string, seed: string) {
      const result = await db.query(`INSERT INTO question_banks(kind,checksum,is_demo) VALUES ($1,$2,true)
        ON CONFLICT (kind,checksum) DO UPDATE SET checksum=EXCLUDED.checksum RETURNING id`,[kind,hash(seed)])
      return result.rows[0].id
    }
    const practice = await bank('practice','local-taxonomy-v2')
    for (const [i, group] of categories.entries()) {
      for (const [j, animal] of group.slice(3).entries()) {
        const names = animal.split('/')
        const prompts = ['Which group does this animal belong to?', 'Do której grupy należy to zwierzę?', 'Bij welke groep hoort dit dier?']
        const content = Object.fromEntries(['en','pl','nl'].map((lang,k) => [lang, {
          prompt: names[k] + ' · ' + prompts[k], options: categories.map(g => g[k]), explanation:explanations[i][k]
        }]))
        await db.query(`INSERT INTO questions(bank_id,code,topic,correct_option,translations) VALUES ($1,$2,'wildlife',$3,$4) ON CONFLICT DO NOTHING`,
          [practice, 'P' + i + j, 'ABCD'[i], content])
      }
    }
    const contest = await bank('competition','local-demo-' + sample.checksum)
    await db.query(`INSERT INTO questions(bank_id,code,topic,correct_option,translations) SELECT $1, 'D-' || code, topic, correct_option, translations
      FROM questions WHERE bank_id=$2 ON CONFLICT DO NOTHING`,[contest,sample.id])
    let event = (await db.query(`SELECT id FROM competitions WHERE is_demo AND finalised_at IS NULL
      AND closes_at > now() + interval '560 seconds' ORDER BY opens_at DESC LIMIT 1`)).rows[0]
    if (!event) {
      event = (await db.query(`INSERT INTO competitions(name,bank_id,question_count,ranking_mode,prize_places,opens_at,closes_at,is_demo)
        VALUES ('Local demo',$1,25,'combined',3,now(),now()+interval '7 days',true) RETURNING id`,[contest])).rows[0]
    }
  })
  console.log('Local demo ready. Open /quiz, choose a university and use a fictitious example.com email.')
} finally { await pool.end() }
