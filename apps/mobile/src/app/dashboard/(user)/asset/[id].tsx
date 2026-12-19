import { useLocalSearchParams } from 'expo-router'

import { AssetDetailScreen } from '~/modules/product/asset-detail-screen'

export default function AssetDetail() {
  const { id } = useLocalSearchParams<{ id: string }>()
  // A fresh screen per asset: nothing from the one opened before is shown while this one loads.
  return <AssetDetailScreen key={id} id={id} />
}
