Pod::Spec.new do |s|
  s.name           = 'NumericKernels'
  s.version        = '1.0.0'
  s.summary        = 'The inner loops of sleep staging and breathing rate'
  s.description    = 'Runs the inner loops of the OpenHoop engine over a whole night, with exactly the results of the JavaScript ones.'
  s.license        = 'GPL-3.0-only'
  s.author         = 'OpenHoop'
  s.homepage       = 'https://github.com/DarioDML/OpenHoop'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/DarioDML/OpenHoop.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files   = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
