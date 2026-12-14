import { PopupHome } from '~/modules/capture/popup-home'
import { Layout, render } from '~/modules/common/layout/layout'

const Popup = () => {
  return (
    <Layout className="w-92 gap-6">
      <PopupHome />
    </Layout>
  )
}

render('root', <Popup />)
