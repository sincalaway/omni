@echo off
chcp 65001 >nul
call "%OMNI_WINDOWS_VSDEVCMD%" -no_logo -arch=%OMNI_WINDOWS_NATIVE_ARCH% -host_arch=%OMNI_WINDOWS_NATIVE_ARCH%
if errorlevel 1 exit /b 1
echo OMNI_WINDOWS_NATIVE_ENVIRONMENT
set
