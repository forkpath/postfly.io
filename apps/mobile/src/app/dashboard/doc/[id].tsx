import { useLocalSearchParams } from 'expo-router'

import { DocScreen } from '~/modules/product/doc/doc-screen'

export default function Doc() {
  const { id } = useLocalSearchParams<{ id: string }>()
  // A fresh page per document: no text or state from the one opened before may leak into it.
  return <DocScreen key={id} id={id} />
}
