import Skeleton from '../chats/components/Skeleton/Skeleton.jsx'

/** What shows while a page or a part of one loads: the shape of what is coming, the same as in Chats, Wallet and the Android app. */
export default function Loading({ small = false, kind = 'page' }: { small?: boolean; kind?: 'page' | 'cards' | 'rows' }) {
  return (
    <div className="loading" aria-busy="true">
      <Skeleton kind={kind} count={small ? 1 : undefined} />
    </div>
  )
}
