import './Skeleton.css'

/** One grey shape. */
export function Bone({ w = '100%', h = 14, round = false }) {
    return <span className={round ? 'sk__b sk__b--round' : 'sk__b'} style={{ width: w, height: h }} />
}

/** A number or a word inside a line of text. */
export function WordBone({ w = '3.5em', label = 'Loading' }) {
    return <span className="sk__b sk__b--word" style={{ width: w }} role="status" aria-label={label} />
}

const many = (count, make) => Array.from({ length: count }, (_, i) => make(i))

const shapes = {
    cards: (count) => (
        <div className="sk__cards">
            {many(count, (i) => <div key={i} className="sk__card"><Bone h="auto" /><Bone w="85%" /><Bone w="45%" h={18} /></div>)}
        </div>
    ),
    rows: (count) => many(count, (i) => (
        <div key={i} className="sk__row"><Bone w={48} h={48} round /><span className="sk__lines"><Bone w={`${38 + (i * 17) % 30}%`} /><Bone w={`${60 + (i * 13) % 32}%`} h={12} /></span></div>
    )),
    page: (count) => many(count, (i) => (
        <div key={i} className="sk__panel"><Bone w="42%" h={18} /><Bone /><Bone w="76%" /></div>
    )),
    talk: (count) => many(count, (i) => <Bone key={i} w={`${36 + (i * 19) % 34}%`} h={i % 3 === 0 ? 58 : 38} />),
    wallet: (count) => (
        <>
            <div className="sk__panel"><Bone w="30%" /><Bone w="52%" h={34} /><Bone h={46} /></div>
            {shapes.rows(count)}
        </>
    ),
}

const usual = { cards: 8, rows: 8, page: 3, talk: 7, wallet: 6 }

export default function Skeleton({ kind = 'rows', count = usual[kind] }) {
    return <div className={kind === 'talk' ? 'sk sk__talk' : 'sk'} role="status" aria-label="Loading">{shapes[kind](count)}</div>
}
