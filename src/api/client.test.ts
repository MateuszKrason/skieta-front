import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, SESSION_EXPIRED_EVENT, tokenStore } from './client'

const realAdapter = api.defaults.adapter

function answer(config: InternalAxiosRequestConfig, status: number) {
  const response = { data: { status }, status, statusText: '', headers: {}, config }
  if (status < 400) return Promise.resolve(response)
  return Promise.reject(new AxiosError('refused', undefined, config, null, response))
}

describe('a session that can no longer be renewed', () => {
  beforeEach(() => {
    tokenStore.set('expired', 'expired')
    vi.spyOn(axios, 'post').mockRejectedValue(new Error('refresh refused'))
  })

  afterEach(() => {
    api.defaults.adapter = realAdapter
    tokenStore.clear()
    vi.restoreAllMocks()
  })

  it('leaves the page where it is, says so once, and asks again as a visitor', async () => {
    const sent: unknown[] = []
    api.defaults.adapter = (config) => {
      const authorization = config.headers.Authorization
      sent.push(authorization ?? null)
      return answer(config, authorization ? 401 : 200)
    }
    const expired = vi.fn()
    window.addEventListener(SESSION_EXPIRED_EVENT, expired)
    const address = window.location.href

    const { data } = await api.get('/splits/s/some-token/')

    expect(data).toEqual({ status: 200 })
    expect(sent).toEqual(['Bearer expired', null])
    expect(expired).toHaveBeenCalledTimes(1)
    expect(tokenStore.getAccess()).toBeNull()
    expect(window.location.href).toBe(address)
    window.removeEventListener(SESSION_EXPIRED_EVENT, expired)
  })

  it('does not loop when the endpoint needs an account', async () => {
    let calls = 0
    api.defaults.adapter = (config) => {
      calls += 1
      return answer(config, 401)
    }
    await expect(api.get('/auth/me/')).rejects.toMatchObject({ response: { status: 401 } })
    expect(calls).toBe(2)
  })
})
