import { createContext, useContext } from 'react'
import type { User, Insights, Category } from '../api/types'
export type Seed = { admin: User | null; data?: unknown; report?: Insights; more?: boolean; categories?: Category[] }
export const Initial = createContext<Seed | undefined>(undefined)
export function useInitial<T>() {
  return useContext(Initial)?.data as T | undefined
}
