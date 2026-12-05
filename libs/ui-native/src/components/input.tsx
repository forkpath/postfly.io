import type { TextInputProps } from 'react-native'

import { cva } from 'class-variance-authority'
import { TextInput } from 'react-native'

import { cn } from '@libs/ui-core'

const inputVariants = cva(
  'border-input native:leading-[1.25] text-foreground bg-muted flex h-10 w-full min-w-0 flex-row items-center rounded-full border px-4 py-1 font-sans text-base'
)

function Input({
  className,
  placeholderTextColorClassName,
  selectionColorClassName,
  ...props
}: TextInputProps & React.RefAttributes<React.ComponentRef<typeof TextInput>>) {
  return (
    <TextInput
      className={cn(inputVariants(), props.editable === false && 'opacity-50', className)}
      placeholderTextColorClassName={cn('accent-muted-foreground', placeholderTextColorClassName)}
      selectionColorClassName={cn('accent-foreground', selectionColorClassName)}
      {...props}
    />
  )
}

export { inputVariants, Input }
