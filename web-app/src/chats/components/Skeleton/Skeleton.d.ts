import type { ReactElement } from 'react'

export function Bone(props: { w?: string | number; h?: string | number; round?: boolean }): ReactElement
export function WordBone(props: { w?: string; label?: string }): ReactElement
export default function Skeleton(props: { kind?: 'cards' | 'rows' | 'page' | 'talk' | 'wallet'; count?: number }): ReactElement
