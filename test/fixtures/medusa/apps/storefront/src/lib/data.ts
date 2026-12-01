import { sdk } from "./sdk"

export const getCustom = (id: string) => sdk.client.fetch(`/store/custom/${id}`)
export const listCustom = () => sdk.client.fetch("/store/custom")
export const products = () => sdk.client.fetch("/store/products")
