import { createContext, ReactNode, useContext, useEffect, useRef, useState } from 'react'
import type { Transfer } from '@shared/types'
import { api } from '../api'
import { invalidate } from './query'

const Ctx = createContext<Transfer[]>([])

/** Live list of uploads/downloads from the main process. */
export function TransfersProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Transfer[]>([])
  const running = useRef(new Set<string>())

  useEffect(() => {
    void api.transfers.list().then(setList)
    const offTransfers = api.transfers.onChanged((next) => {
      // When something finishes, refresh what's on screen.
      const nowRunning = new Set(next.filter((t) => t.state === 'running').map((t) => t.id))
      const finished = [...running.current].some((id) => !nowRunning.has(id))
      running.current = nowRunning
      if (finished) invalidate()
      setList(next)
    })
    const offChanged = api.drive.onChanged(() => invalidate())
    return () => {
      offTransfers()
      offChanged()
    }
  }, [])

  return <Ctx.Provider value={list}>{children}</Ctx.Provider>
}

export function useTransfers(): Transfer[] {
  return useContext(Ctx)
}
