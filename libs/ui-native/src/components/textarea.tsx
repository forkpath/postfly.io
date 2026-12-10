import type { TextInputProps } from 'react-native'

import { TextInput } from 'react-native'

import { cn } from '@libs/ui-core'

function Textarea({
  className,
  multiline = true,
  numberOfLines = 8,
  placeholderTextColorClassName,
  selectionColorClassName,
  ...props
}: TextInputProps & React.RefAttributes<React.ComponentRef<typeof TextInput>>) {
  return (
    <TextInput
      className={cn(
        'text-foreground border-input bg-muted flex min-h-16 w-full flex-row rounded-sm border px-4 py-3 font-sans text-base',
        props.editable === false && 'opacity-50',
        className
      )}
      placeholderTextColorClassName={cn('accent-muted-foreground', placeholderTextColorClassName)}
      selectionColorClassName={cn('accent-foreground', selectionColorClassName)}
      multiline={multiline}
      numberOfLines={numberOfLines}
      textAlignVertical="top"
      {...props}
    />
  )
}

export { Textarea }
