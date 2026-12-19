import { Redirect } from 'expo-router'

import { pathsConfig } from '~/config/paths'

/** 工作区没有单独的首页：内容都在产品的标签页里。这里只留成员与设置两页。 */
export default function OrganizationIndex() {
  return <Redirect href={pathsConfig.dashboard.user.index} />
}
