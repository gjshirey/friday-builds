#include "JamGameMode.h"
#include "JamCharacter.h"

AJamGameMode::AJamGameMode()
{
    bUseSeamlessTravel = true;
    DefaultPawnClass = AJamCharacter::StaticClass();
}
