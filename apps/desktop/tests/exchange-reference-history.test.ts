import { describe, expect, it, vi } from 'vitest'
import type { ExchangeClient, Kline } from '../src/renderer/src/features/exchange/client'
import {
  historyDate, historyWindow, isReferenceHistory, requestReferenceHistory, type ReferenceData,
} from '../src/renderer/src/features/exchange/trading/referenceHistoryData'

const code = 'XJZG'
const marketId = 'test-offer'
const cutoff = Date.UTC(2026, 10, 15)
function sample(): ReferenceData {
  const d1: Kline[] = Array.from({ length: 90 }, (_, i) => ({
    t: cutoff - (90-i)*86400000, o:50000, h:50100, l:49000, c:49950, v:20,
  }))
  return { code, marketId, simulated:true, anchor:50000, cutoff, series:{ d1, m1:[d1[89]], m5:[d1[89]], h1:[d1[89]], d7:[d1[0]], d30:[d1[0]] } }
}

describe('独立模拟历史', () => {
  it('真实标记、股票和批次必须逐项匹配，少于90个交易日不作完整历史展示', () => {
    const data=sample()
    expect(isReferenceHistory(data,code,marketId)).toBe(true)
    expect(isReferenceHistory({...data,simulated:false},code,marketId)).toBe(false)
    expect(isReferenceHistory(data,'XMWL',marketId)).toBe(false)
    expect(isReferenceHistory(data,code,'another')).toBe(false)
    expect(isReferenceHistory({...data,series:{...data.series,d1:data.series.d1.slice(1)}},code,marketId)).toBe(false)
  })

  it.each([
    { t:cutoff }, { t:cutoff-91*86400000 }, { h:100 }, { l:51000 }, { v:-1 }, { c:NaN }, { o:0 },
  ])('拒绝非法或越界的模拟行情 %j', invalid => {
    const data=sample()
    data.series.d1[50]={...data.series.d1[50],...invalid}
    expect(isReferenceHistory(data,code,marketId)).toBe(false)
  })

  it('使用专门接口，同一批次合并请求，不访问实盘K线、交易和账户',async()=>{
    const data=sample()
    const fetch=vi.fn().mockResolvedValue(data)
    const client={pvpRequest:fetch} as unknown as ExchangeClient
    const inputs=await Promise.all([requestReferenceHistory(client,code,marketId),requestReferenceHistory(client,code,marketId)])
    expect(inputs).toEqual([data,data])
    expect(fetch.mock.calls).toEqual([['/reference-history?code=XJZG']])
    await expect(requestReferenceHistory(client,code,'different')).rejects.toThrow('invalid_reference_history')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('旧客户端缺少接口、旧服务 404 均不显示入口',async()=>{
    expect(await requestReferenceHistory({} as ExchangeClient,code)).toBeNull()
    for (const error of [{code:'not_found'},{code:'reference_unavailable'},{code:'http_404'}]) {
      const client={pvpRequest:vi.fn().mockRejectedValue(error)} as unknown as ExchangeClient
      expect(await requestReferenceHistory(client,code,marketId)).toBeNull()
    }
  })

  it('暂时断网后允许重试，不以实盘或客户端补造数据替代',async()=>{
    const data=sample()
    const fetch=vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(data)
    const client={pvpRequest:fetch} as unknown as ExchangeClient
    await expect(requestReferenceHistory(client,code,marketId)).rejects.toThrow('offline')
    expect(await requestReferenceHistory(client,code,marketId)).toEqual(data)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('按 36 或 90 根分页，时间保持 UTC，窗口不会修改数据源',()=>{
    const rows=sample().series.d1
    const current=historyWindow(rows,90,36)
    expect(current).toMatchObject({start:54,end:90})
    expect(historyWindow(rows,current.start,36)).toMatchObject({start:18,end:54})
    expect(historyWindow(rows,18,36)).toMatchObject({start:0,end:36})
    expect(historyWindow(rows,999,90)).toMatchObject({start:0,end:90})
    expect(historyDate(rows[89].t,true)).toBe('2026-11-14 00:00')
    current.rows.pop()
    expect(rows).toHaveLength(90)
  })
})
